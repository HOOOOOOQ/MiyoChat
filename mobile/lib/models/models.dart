import '../services/e2ee_service.dart';

/// Model data yang dipakai UI. Semua `fromJson` defensif: server bisa
/// menambah field tanpa mematahkan aplikasi versi lama.

class UserProfile {
  final String id;
  final String? username;
  final String displayName;
  final String? photoUrl;
  final String? about;
  final bool usernameSet;

  const UserProfile({
    required this.id,
    required this.username,
    required this.displayName,
    this.photoUrl,
    this.about,
    this.usernameSet = false,
  });

  factory UserProfile.fromJson(Map<String, dynamic> json) => UserProfile(
        id: json['id'] as String,
        username: json['username'] as String?,
        displayName: (json['displayName'] as String?) ?? 'Pengguna',
        photoUrl: json['photoUrl'] as String?,
        about: json['about'] as String?,
        usernameSet: json['usernameSet'] == true,
      );

  String get label => username != null && username!.isNotEmpty ? '@$username' : displayName;
}

class Peer {
  final String id;
  final String? username;
  final String displayName;
  final String? photoUrl;
  final String? about;
  final DateTime? lastSeenAt;

  const Peer({
    required this.id,
    required this.username,
    required this.displayName,
    this.photoUrl,
    this.about,
    this.lastSeenAt,
  });

  factory Peer.fromJson(Map<String, dynamic> json) => Peer(
        id: json['id'] as String,
        username: json['username'] as String?,
        displayName: (json['displayName'] as String?) ?? 'Pengguna',
        photoUrl: json['photoUrl'] as String?,
        about: json['about'] as String?,
        lastSeenAt: _date(json['lastSeenAt']),
      );
}

class ChatMessage {
  final String id;
  final String conversationId;
  final String senderId;
  final String kind;
  final CipherEnvelope? ciphertext;
  final String? hint;
  final bool hasMedia;
  final String? clientMessageId;
  final List<String> deliveredBy;
  final List<String> readBy;
  final DateTime createdAt;

  /// Hasil dekripsi di klien (bukan dari server).
  final String? text;
  final MessageMedia? media;
  final bool pending;
  final bool failed;

  const ChatMessage({
    required this.id,
    required this.conversationId,
    required this.senderId,
    required this.kind,
    required this.ciphertext,
    this.hint,
    this.hasMedia = false,
    this.clientMessageId,
    required this.deliveredBy,
    required this.readBy,
    required this.createdAt,
    this.text,
    this.media,
    this.pending = false,
    this.failed = false,
  });

  factory ChatMessage.fromJson(Map<String, dynamic> json) => ChatMessage(
        id: json['id'] as String,
        conversationId: json['conversationId'] as String,
        senderId: json['senderId'] as String,
        kind: (json['kind'] as String?) ?? 'text',
        ciphertext: CipherEnvelope.fromJson(json['ciphertext']),
        hint: json['hint'] as String?,
        hasMedia: json['hasMedia'] == true,
        clientMessageId: json['clientMessageId'] as String?,
        deliveredBy: (json['deliveredBy'] as List?)?.cast<String>() ?? const [],
        readBy: (json['readBy'] as List?)?.cast<String>() ?? const [],
        createdAt: _date(json['createdAt']) ?? DateTime.now(),
      );

  ChatMessage copyWith({
    String? text,
    MessageMedia? media,
    List<String>? deliveredBy,
    List<String>? readBy,
    bool? pending,
    bool? failed,
  }) =>
      ChatMessage(
        id: id,
        conversationId: conversationId,
        senderId: senderId,
        kind: kind,
        ciphertext: ciphertext,
        hint: hint,
        hasMedia: hasMedia,
        clientMessageId: clientMessageId,
        deliveredBy: deliveredBy ?? this.deliveredBy,
        readBy: readBy ?? this.readBy,
        createdAt: createdAt,
        text: text ?? this.text,
        media: media ?? this.media,
        pending: pending ?? this.pending,
        failed: failed ?? this.failed,
      );

  /// Status untuk centang: pending → terkirim → dibaca.
  MessageStatus statusFor(String myUserId) {
    if (failed) return MessageStatus.failed;
    if (pending) return MessageStatus.sending;
    final others = readBy.where((id) => id != senderId).toList();
    if (others.isNotEmpty) return MessageStatus.read;
    final delivered = deliveredBy.where((id) => id != senderId).toList();
    if (delivered.isNotEmpty) return MessageStatus.delivered;
    return MessageStatus.sent;
  }
}

enum MessageStatus { sending, sent, delivered, read, failed }

class MessageMedia {
  final String url;
  final String? name;
  final String? mime;
  final int? size;
  final String? keyBase64;
  final String? ivBase64;
  /// Tag autentikasi AES-GCM file (dibutuhkan agar dekripsi bisa memverifikasi
  /// integritas; web & Flutter sepakat memakai nama kunci `msgMacB64`).
  final String? macBase64;

  const MessageMedia({
    required this.url,
    this.name,
    this.mime,
    this.size,
    this.keyBase64,
    this.ivBase64,
    this.macBase64,
  });

  factory MessageMedia.fromJson(Map<String, dynamic> json) => MessageMedia(
        url: json['url'] as String,
        name: json['name'] as String?,
        mime: json['mime'] as String?,
        size: (json['size'] as num?)?.toInt(),
        keyBase64: json['keyB64'] as String?,
        ivBase64: json['ivB64'] as String?,
        macBase64: json['msgMacB64'] as String?,
      );

  Map<String, dynamic> toJson() => {
        'url': url,
        if (name != null) 'name': name,
        if (mime != null) 'mime': mime,
        if (size != null) 'size': size,
        if (keyBase64 != null) 'keyB64': keyBase64,
        if (ivBase64 != null) 'ivB64': ivBase64,
        if (macBase64 != null) 'msgMacB64': macBase64,
      };

  bool get isImage => (mime ?? '').startsWith('image/');
}

class ConversationSummary {
  final String id;
  final Peer? peer;
  final String? lastText;
  final DateTime? lastAt;
  final int unreadCount;
  final String? lastSenderId;
  final bool lastReadByPeer;
  final bool lastIsMedia;
  final String? lastCiphertext;
  final String? lastNonce;
  final String? lastHint;

  const ConversationSummary({
    required this.id,
    required this.peer,
    this.lastText,
    this.lastAt,
    this.unreadCount = 0,
    this.lastSenderId,
    this.lastReadByPeer = false,
    this.lastIsMedia = false,
    this.lastCiphertext,
    this.lastNonce,
    this.lastHint,
  });

  factory ConversationSummary.fromJson(Map<String, dynamic> json) {
    final last = json['lastMessage'] as Map<String, dynamic>?;
    return ConversationSummary(
      id: json['id'] as String,
      peer: json['peer'] == null ? null : Peer.fromJson(json['peer'] as Map<String, dynamic>),
      lastText: last?['text'] as String?,
      lastAt: _date(last?['createdAt'] ?? json['lastMessageAt']),
      unreadCount: (json['unreadCount'] as num?)?.toInt() ?? 0,
      lastSenderId: last?['senderId'] as String?,
      lastReadByPeer: ((last?['readBy'] as List?) ?? const []).length > 1,
      lastIsMedia: last?['hint'] == 'media' || last?['hasMedia'] == true,
      lastCiphertext: (last?['ciphertext'] as Map?)?['ciphertext'] as String?,
      lastNonce: (last?['ciphertext'] as Map?)?['nonce'] as String?,
      lastHint: last?['hint'] as String?,
    );
  }

  ConversationSummary copyWith({
    String? lastText,
    DateTime? lastAt,
    int? unreadCount,
    String? lastSenderId,
    bool? lastReadByPeer,
    bool? lastIsMedia,
    String? lastCiphertext,
    String? lastNonce,
    String? lastHint,
  }) =>
      ConversationSummary(
        id: id,
        peer: peer,
        lastText: lastText ?? this.lastText,
        lastAt: lastAt ?? this.lastAt,
        unreadCount: unreadCount ?? this.unreadCount,
        lastSenderId: lastSenderId ?? this.lastSenderId,
        lastReadByPeer: lastReadByPeer ?? this.lastReadByPeer,
        lastIsMedia: lastIsMedia ?? this.lastIsMedia,
        lastCiphertext: lastCiphertext ?? this.lastCiphertext,
        lastNonce: lastNonce ?? this.lastNonce,
        lastHint: lastHint ?? this.lastHint,
      );
}

class LinkedDevice {
  final String id;
  final String label;
  final String platform;
  final DateTime? lastSeenAt;
  final bool revoked;
  final bool current;
  final bool hasE2eeKey;

  const LinkedDevice({
    required this.id,
    required this.label,
    required this.platform,
    this.lastSeenAt,
    this.revoked = false,
    this.current = false,
    this.hasE2eeKey = false,
  });

  factory LinkedDevice.fromJson(Map<String, dynamic> json) => LinkedDevice(
        id: json['id'] as String,
        label: (json['label'] as String?) ?? 'Perangkat',
        platform: (json['platform'] as String?) ?? 'unknown',
        lastSeenAt: _date(json['lastSeenAt']),
        revoked: json['revokedAt'] != null,
        current: json['current'] == true,
        hasE2eeKey: json['hasE2eeKey'] == true,
      );
}

DateTime? _date(dynamic value) {
  if (value is! String) return null;
  return DateTime.tryParse(value)?.toLocal();
}
