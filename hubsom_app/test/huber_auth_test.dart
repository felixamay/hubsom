import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:hubsom_app/core/auth/auth_routes.dart';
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
    final dir = Directory.systemTemp.createTempSync('hubsom-hive');
    Hive.init(dir.path);
    await LocalStore.init();
  });

  test('homeForUser sends Huber accounts to /huber', () {
    expect(AuthRoutes.homeForUser('huber'), '/huber');
    expect(AuthRoutes.homeForUser('driver'), '/huber');
    expect(AuthRoutes.homeForUser('buyer'), '/account');
    expect(
      AuthRoutes.homeForUser('huber', callback: '/account'),
      '/huber',
    );
    expect(
      AuthRoutes.homeForUser('huber', callback: '/checkout'),
      '/checkout',
    );
    expect(AuthRoutes.isHuberRole('huber'), isTrue);
    expect(AuthRoutes.requiresHuber('/huber/hub'), isTrue);
    expect(AuthRoutes.requiresHuber('/account'), isFalse);
  });

  test('dispatch, accept, and complete stay on the same Hubsom account', () async {
    final driverUser = HubsomUser(
      id: 'u1',
      email: 'rider@hubsom.test',
      name: 'Ama Rider',
      role: 'huber',
      huberId: 'huber-u1',
      phone: '0240000000',
    );
    final profile = await LocalHuberStore.ensureProfileForUser(
      driverUser,
      details: const HuberSignUpDetails(phone: '0240000000'),
    );
    await LocalHuberStore.verifyIdentity(
      huberId: profile.id,
      idType: 'GHANA_CARD',
      idNumber: 'GHA-1234-5678',
    );
    await LocalHuberStore.setOnline(profile.id, true);

    final order = Order(
      id: 'ord_1',
      subtotalGhs: 80,
      status: 'paid',
      lines: const [
        OrderLine(
          productId: 'p1',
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
    expect(dispatched.offers, isNotEmpty);
    expect(dispatched.offers.first.huberId, profile.id);

    final offer = LocalHuberStore.openOffersForDriver(profile.id).first;
    final delivery = await LocalHuberStore.acceptOffer(
      offerId: offer.id,
      driver: LocalHuberStore.profileById(profile.id)!,
    );
    expect(delivery.shipmentId, shipment.id);
    expect(LocalHuberStore.getShipment(shipment.id)?.status, 'assigned');

    final done = await LocalHuberStore.completeWithPod(delivery.id);
    expect(done.status, 'delivered');
    expect(LocalHuberStore.getShipment(shipment.id)?.status, 'delivered');
    expect(LocalHuberStore.profileById(profile.id)!.walletBalanceGhs, greaterThan(0));
  });

  test('Offer to Hubers skips unverified Become-a-Huber accounts', () async {
    final buyerTurnedHuber = HubsomUser(
      id: 'u-buyer',
      email: 'kojo@hubsom.test',
      name: 'Kojo Buyer',
      role: 'huber',
      huberId: 'huber-u-buyer',
      phone: '0242222222',
    );
    await LocalHuberStore.ensureProfileForUser(
      buyerTurnedHuber,
      details: const HuberSignUpDetails(phone: '0242222222'),
    );

    final order = Order(
      id: 'ord_unverified',
      subtotalGhs: 40,
      status: 'paid',
      lines: const [
        OrderLine(
          productId: 'p1',
          name: 'Shea butter',
          quantity: 1,
          unitPriceGhs: 40,
          lineTotalGhs: 40,
          category: 'beauty',
        ),
      ],
      shipping: const OrderShipping(
        recipientName: 'Ama Buyer',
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

    await expectLater(
      LocalHuberStore.dispatchToHubers(shipment),
      throwsA(
        isA<StateError>().having(
          (e) => e.toString(),
          'toString',
          contains('approved Hubers riders are available'),
        ),
      ),
    );
    expect(LocalHuberStore.openOffersForDriver('huber-u-buyer'), isEmpty);
  });

  test('verified online rider is offered; unverified peer is not', () async {
    final verifiedUser = HubsomUser(
      id: 'u-ama',
      email: 'ama@hubsom.test',
      name: 'Ama Rider',
      role: 'huber',
      huberId: 'huber-u-ama',
      phone: '0240000000',
    );
    final verified = await LocalHuberStore.ensureProfileForUser(
      verifiedUser,
      details: const HuberSignUpDetails(phone: '0240000000'),
    );
    await LocalHuberStore.verifyIdentity(
      huberId: verified.id,
      idType: 'GHANA_CARD',
      idNumber: 'GHA-1234-5678',
    );
    await LocalHuberStore.setOnline(verified.id, true);

    final unverifiedUser = HubsomUser(
      id: 'u-skip',
      email: 'skip@hubsom.test',
      name: 'Skip Verify',
      role: 'huber',
      huberId: 'huber-u-skip',
      phone: '0243333333',
    );
    final unverified = await LocalHuberStore.ensureProfileForUser(
      unverifiedUser,
      details: const HuberSignUpDetails(phone: '0243333333'),
    );

    final order = Order(
      id: 'ord_mixed_riders',
      subtotalGhs: 40,
      status: 'paid',
      lines: const [
        OrderLine(
          productId: 'p1',
          name: 'Shea butter',
          quantity: 1,
          unitPriceGhs: 40,
          lineTotalGhs: 40,
          category: 'beauty',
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
    expect(dispatched.offers.length, 1);
    expect(dispatched.offers.single.huberId, verified.id);
    expect(LocalHuberStore.openOffersForDriver(unverified.id), isEmpty);
  });

  test('Accept rejects a rider whose identity is no longer approved', () async {
    final user = HubsomUser(
      id: 'u-revoke',
      email: 'revoke@hubsom.test',
      name: 'Revoked Rider',
      role: 'huber',
      huberId: 'huber-u-revoke',
      phone: '0244444444',
    );
    final profile = await LocalHuberStore.ensureProfileForUser(
      user,
      details: const HuberSignUpDetails(phone: '0244444444'),
    );
    await LocalHuberStore.verifyIdentity(
      huberId: profile.id,
      idType: 'GHANA_CARD',
      idNumber: 'GHA-9999',
    );
    await LocalHuberStore.setOnline(profile.id, true);

    final order = Order(
      id: 'ord_revoke',
      subtotalGhs: 40,
      status: 'paid',
      lines: const [
        OrderLine(
          productId: 'p1',
          name: 'Shea butter',
          quantity: 1,
          unitPriceGhs: 40,
          lineTotalGhs: 40,
          category: 'beauty',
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
    await LocalHuberStore.upsertProfile(
      LocalHuberStore.profileById(profile.id)!.copyWith(
        verificationStatus: 'pending',
      ),
    );

    await expectLater(
      LocalHuberStore.acceptOffer(
        offerId: dispatched.offers.single.id,
        driver: LocalHuberStore.profileById(profile.id)!,
      ),
      throwsA(
        isA<StateError>().having(
          (e) => e.toString(),
          'toString',
          contains('Verify your identity'),
        ),
      ),
    );
    expect(LocalHuberStore.getShipment(shipment.id)?.assignedHuberId, isNull);
  });
}
