import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:hubsom_app/core/services/cloud_store.dart';
import 'package:hubsom_app/core/services/local_huber_store.dart';
import 'package:hubsom_app/core/services/local_store.dart';
import 'package:hubsom_app/models/huber.dart';
import 'package:hubsom_app/models/order.dart';
import 'package:hubsom_app/models/user.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final upserts = <String, List<List<Map<String, dynamic>>>>{};

  setUp(() async {
    CloudStore.useNetwork = false;
    upserts.clear();
    CloudStore.debugOnUpsert = (collection, rows) {
      upserts.putIfAbsent(collection, () => []).add(rows);
    };
    SharedPreferences.setMockInitialValues({});
    final dir = Directory.systemTemp.createTempSync('hubsom-stale-cloud');
    Hive.init(dir.path);
    await LocalStore.init();
  });

  tearDown(() {
    CloudStore.debugOnUpsert = null;
  });

  List<String> lastIds(String collection) {
    final batches = upserts[collection];
    if (batches == null || batches.isEmpty) return const [];
    return batches.last
        .map((row) => '${row['id'] ?? ''}')
        .where((id) => id.isNotEmpty)
        .toList();
  }

  test('completing a delivery does not replay another rider wallet to cloud',
      () async {
    final amaUser = HubsomUser(
      id: 'u-ama',
      email: 'ama@hubsom.test',
      name: 'Ama Rider',
      role: 'huber',
      huberId: 'huber-ama',
      phone: '0240000001',
    );
    final kofiUser = HubsomUser(
      id: 'u-kofi',
      email: 'kofi@hubsom.test',
      name: 'Kofi Rider',
      role: 'huber',
      huberId: 'huber-kofi',
      phone: '0240000002',
    );

    var ama = await LocalHuberStore.ensureProfileForUser(
      amaUser,
      details: const HuberSignUpDetails(phone: '0240000001'),
    );
    var kofi = await LocalHuberStore.ensureProfileForUser(
      kofiUser,
      details: const HuberSignUpDetails(phone: '0240000002'),
    );
    await LocalHuberStore.verifyIdentity(
      huberId: ama.id,
      idType: 'GHANA_CARD',
      idNumber: 'GHA-1111',
    );
    await LocalHuberStore.verifyIdentity(
      huberId: kofi.id,
      idType: 'GHANA_CARD',
      idNumber: 'GHA-2222',
    );
    ama = LocalHuberStore.profileById(ama.id)!;
    kofi = LocalHuberStore.profileById(kofi.id)!;
    await LocalHuberStore.setOnline(ama.id, true);
    await LocalHuberStore.setOnline(kofi.id, true);

    // Stale hydrate: this device still has Kofi's earlier wallet.
    await LocalHuberStore.upsertProfile(
      kofi.copyWith(walletBalanceGhs: 40, todayEarningsGhs: 40),
    );

    final order = Order(
      id: 'ord_ama',
      subtotalGhs: 80,
      status: 'paid',
      lines: const [
        OrderLine(
          productId: 'p1',
          sellerId: 'seller-1',
          name: 'Wax print',
          quantity: 1,
          unitPriceGhs: 80,
          lineTotalGhs: 80,
          category: 'fashion',
        ),
      ],
      shipping: const OrderShipping(
        recipientName: 'Kojo Buyer',
        phone: '0241111111',
        line1: '12 Spintex Rd',
        city: 'Accra',
        region: 'Greater Accra',
        location: GeoLocation(latitude: 5.63, longitude: -0.17),
      ),
      createdAt: DateTime.now().toUtc().toIso8601String(),
    );
    await LocalHuberStore.saveOrder(order);
    final shipment = await LocalHuberStore.createShipmentFromOrders(
      orderIds: [order.id],
      sellerId: 'seller-1',
      createdByUserId: 'seller-1',
    );
    final dispatched = await LocalHuberStore.dispatchToHubers(shipment);
    final offer = dispatched.offers.firstWhere((o) => o.huberId == ama.id);
    final delivery = await LocalHuberStore.acceptOffer(
      offerId: offer.id,
      driver: LocalHuberStore.profileById(ama.id)!,
    );

    upserts[CloudStore.hubers]?.clear();
    await LocalHuberStore.completeWithPod(delivery.id);

    final walletWrites = upserts[CloudStore.hubers] ?? const [];
    expect(walletWrites, isNotEmpty);
    for (final batch in walletWrites) {
      final ids = batch.map((row) => '${row['id']}').toList();
      expect(
        ids,
        isNot(contains(kofi.id)),
        reason: 'Ama completing a job must not rewrite Kofi\'s wallet',
      );
      expect(ids, contains(ama.id));
    }
    expect(LocalHuberStore.profileById(ama.id)!.walletBalanceGhs, greaterThan(0));
  });

  test('updating one order does not rewrite another seller\'s order to cloud',
      () async {
    final mine = Order(
      id: 'ord_mine',
      subtotalGhs: 40,
      status: 'paid',
      lines: const [
        OrderLine(
          productId: 'p-mine',
          sellerId: 'seller-mine',
          name: 'Mine',
          quantity: 1,
          unitPriceGhs: 40,
          lineTotalGhs: 40,
          category: 'fashion',
        ),
      ],
      shipping: const OrderShipping(
        recipientName: 'Ama',
        phone: '0240000001',
        line1: '1 Oxford St',
        city: 'Accra',
        region: 'Greater Accra',
      ),
      createdAt: DateTime.now().toUtc().toIso8601String(),
    );
    final theirs = Order(
      id: 'ord_theirs',
      subtotalGhs: 90,
      status: 'shipped',
      lines: const [
        OrderLine(
          productId: 'p-theirs',
          sellerId: 'seller-theirs',
          name: 'Theirs',
          quantity: 1,
          unitPriceGhs: 90,
          lineTotalGhs: 90,
          category: 'fashion',
        ),
      ],
      shipping: const OrderShipping(
        recipientName: 'Kofi',
        phone: '0240000002',
        line1: '2 Oxford St',
        city: 'Accra',
        region: 'Greater Accra',
      ),
      createdAt: DateTime.now().toUtc().toIso8601String(),
    );
    await LocalHuberStore.saveOrder(mine);
    await LocalHuberStore.saveOrder(theirs);

    upserts[CloudStore.orders]?.clear();
    await LocalHuberStore.updateOrderStatus(mine.id, 'processing');

    expect(lastIds(CloudStore.orders), [mine.id]);
    expect(LocalHuberStore.getOrder(theirs.id)?.status, 'shipped');
  });
}
