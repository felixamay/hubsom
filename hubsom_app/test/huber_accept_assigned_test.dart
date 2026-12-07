import 'dart:convert';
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

  setUp(() async {
    CloudStore.useNetwork = false;
    SharedPreferences.setMockInitialValues({});
    final dir = Directory.systemTemp.createTempSync('hubsom-huber-accept');
    Hive.init(dir.path);
    await LocalStore.init();
  });

  test('stale second Accept cannot take a job already assigned to another rider',
      () async {
    final ama = await _verifiedRider(
      id: 'u-ama',
      email: 'ama@hubsom.test',
      name: 'Ama Rider',
      huberId: 'huber-ama',
    );
    final kojo = await _verifiedRider(
      id: 'u-kojo',
      email: 'kojo@hubsom.test',
      name: 'Kojo Rider',
      huberId: 'huber-kojo',
    );

    final order = Order(
      id: 'ord_assign_1',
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
        recipientName: 'Buyer',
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
    expect(dispatched.offers.length, 2);

    final amaOffer = LocalHuberStore.openOffersForDriver(ama.id).single;
    final kojoOffer = LocalHuberStore.openOffersForDriver(kojo.id).single;

    await LocalHuberStore.acceptOffer(offerId: amaOffer.id, driver: ama);
    expect(LocalHuberStore.getShipment(shipment.id)?.assignedHuberId, ama.id);
    expect(
      LocalHuberStore.listDeliveries()
          .where((d) => d.shipmentId == shipment.id)
          .length,
      1,
    );

    // Other device still showing Kojo's offer as open after Ama accepted.
    final restored = LocalHuberStore.listOffers()
        .map((o) => o.id == kojoOffer.id ? o.copyWith(status: 'sent') : o)
        .toList();
    await LocalStore.setString(
      'huberOffers',
      jsonEncode(restored.map((o) => o.toJson()).toList()),
    );
    expect(LocalHuberStore.openOffersForDriver(kojo.id), isNotEmpty);

    await expectLater(
      LocalHuberStore.acceptOffer(
        offerId: kojoOffer.id,
        driver: LocalHuberStore.profileById(kojo.id)!,
      ),
      throwsA(
        isA<StateError>().having(
          (e) => e.toString(),
          'toString',
          contains('already accepted'),
        ),
      ),
    );

    expect(LocalHuberStore.getShipment(shipment.id)?.assignedHuberId, ama.id);
    expect(
      LocalHuberStore.listDeliveries()
          .where((d) => d.shipmentId == shipment.id)
          .length,
      1,
    );
    expect(LocalHuberStore.profileById(kojo.id)!.walletBalanceGhs, 0);
  });
}

Future<HuberProfile> _verifiedRider({
  required String id,
  required String email,
  required String name,
  required String huberId,
}) async {
  final user = HubsomUser(
    id: id,
    email: email,
    name: name,
    role: 'huber',
    huberId: huberId,
    phone: '0240000000',
  );
  final profile = await LocalHuberStore.ensureProfileForUser(
    user,
    details: const HuberSignUpDetails(phone: '0240000000'),
  );
  await LocalHuberStore.verifyIdentity(
    huberId: profile.id,
    idType: 'GHANA_CARD',
    idNumber: 'GHA-1234-5678',
  );
  await LocalHuberStore.setOnline(profile.id, true);
  return LocalHuberStore.profileById(profile.id)!;
}
