import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';

import '../../models/order.dart';
import '../../models/user.dart';
import '../config/app_config.dart';
import 'api_client.dart';
import 'api_response.dart';
import 'local_commerce_store.dart';
import 'local_huber_store.dart';
import 'local_store.dart';

/// Payment rails preserved from Hubsom: Stripe, Paystack, MTN MoMo,
/// Telecel Cash, AirtelTigo Money.
class PaymentService {
  PaymentService(this._api);

  final ApiClient _api;

  static const supportedMethods = <String>[
    'stripe',
    'paystack',
    'mtn-momo',
    'telecel-cash',
    'airteltigo-money',
    'wallet',
    'cash-on-delivery',
  ];

  Future<Map<String, dynamic>> checkout({
    required List<Map<String, dynamic>> items,
    required Map<String, dynamic> shipping,
    required List<String> paymentMethods,
    String? streamId,
    bool oneTap = false,
  }) async {
    try {
      final res = await _api.post(
        '/api/checkout',
        data: {
          'items': items,
          'shipping': shipping,
          'paymentMethods': paymentMethods,
          if (streamId != null) 'streamId': streamId,
          'oneTap': oneTap,
        },
      );
      final data = ApiResponse.asMap(res.data);
      if (data != null && (data['order'] != null || data['id'] != null)) {
        return data;
      }
    } catch (_) {}

    final user = _sessionUser();
    final bySeller = <String, List<OrderLine>>{};
    for (final e in items) {
      final qty = (e['quantity'] as num?)?.toInt() ?? 1;
      final price = (e['priceGhs'] as num?)?.toDouble() ?? 0;
      final productId = '${e['productId'] ?? ''}';
      final sellerId = (e['sellerId'] as String?)?.trim().isNotEmpty == true
          ? e['sellerId'] as String
          : LocalCommerceStore.getProduct(productId)?.sellerId ??
              'seller-unknown';
      final line = OrderLine(
        productId: productId,
        sellerId: sellerId,
        name: '${e['name'] ?? 'Item'}',
        image: e['image'] as String?,
        quantity: qty,
        unitPriceGhs: price,
        lineTotalGhs: price * qty,
        category: '${e['category'] ?? 'miscellaneous'}',
      );
      bySeller.putIfAbsent(sellerId, () => []).add(line);
    }
    final dest = OrderShipping.fromJson(shipping);
    final now = DateTime.now().toUtc().toIso8601String();
    final orders = <Order>[];
    for (final entry in bySeller.entries) {
      final sellerLines = entry.value;
      final subtotal = sellerLines.fold<double>(0, (s, e) => s + e.lineTotalGhs);
      final order = Order(
        id: 'ord_${const Uuid().v4().replaceAll('-', '').substring(0, 10)}',
        subtotalGhs: subtotal,
        status: 'paid',
        userId: user?.id,
        buyerName: dest.recipientName,
        buyerEmail: user?.email,
        streamId: streamId,
        oneTap: oneTap,
        lines: sellerLines,
        shipping: dest,
        paymentMethods: paymentMethods,
        createdAt: now,
      );
      await LocalHuberStore.saveOrder(order);
      orders.add(order);
    }
    if (orders.isEmpty) {
      throw StateError('Checkout failed');
    }
    final primary = orders.first;
    return {
      'ok': true,
      'order': primary.toJson(),
      'orderId': primary.id,
      'orderIds': orders.map((o) => o.id).toList(),
      'orders': orders.map((o) => o.toJson()).toList(),
    };
  }

  HubsomUser? _sessionUser() {
    final raw = LocalStore.userJson;
    if (raw == null || raw.isEmpty) return null;
    try {
      return HubsomUser.fromJson(
        Map<String, dynamic>.from(jsonDecode(raw) as Map),
      );
    } catch (_) {
      return null;
    }
  }

  Future<void> openStripeCheckout(String url) async {
    final uri = Uri.parse(url);
    if (await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    } else if (kDebugMode) {
      debugPrint('Cannot launch Stripe URL: $url');
    }
  }

  bool get stripeConfigured => AppConfig.stripePublishableKey.isNotEmpty;
  bool get paystackConfigured => AppConfig.paystackPublicKey.isNotEmpty;
}
