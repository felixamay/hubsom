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

Order unpaidOrder() => Order(
      id: 'ord_unpaid_1',
      subtotalGhs: 80,
      status: 'pending_payment',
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
      ),
      createdAt: DateTime.now().toUtc().toIso8601String(),
    );

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(() async {
    CloudStore.useNetwork = false;
    SharedPreferences.setMockInitialValues({});
    final dir = Directory.systemTemp.createTempSync('hubsom-order-status');
    Hive.init(dir.path);
    await LocalStore.init();
  });

  test('seller order status + ship after huber accept + rider delivered', () async {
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
      id: 'ord_ship_1',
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

    await LocalHuberStore.updateOrderStatus(order.id, 'processing');
    expect(LocalHuberStore.getOrder(order.id)?.status, 'processing');

    final shipment = await LocalHuberStore.createShipmentFromOrders(
      orderIds: [order.id],
      sellerId: 'seller-1',
      createdByUserId: 'seller-1',
    );
    expect(shipment.status, 'ready');
    expect(LocalHuberStore.getOrder(order.id)?.status, 'processing');

    final dispatched = await LocalHuberStore.dispatchToHubers(shipment);
    expect(dispatched.shipment.status, 'offering');

    final offer = LocalHuberStore.openOffersForDriver(profile.id).first;
    await LocalHuberStore.acceptOffer(
      offerId: offer.id,
      driver: LocalHuberStore.profileById(profile.id)!,
    );
    expect(LocalHuberStore.getShipment(shipment.id)?.status, 'assigned');
    expect(LocalHuberStore.getOrder(order.id)?.status, 'processing');

    final shipped = await LocalHuberStore.markShipmentShipped(shipment.id);
    expect(shipped.status, 'shipped');
    expect(LocalHuberStore.getOrder(order.id)?.status, 'shipped');

    final delivery = LocalHuberStore.listDeliveries()
        .firstWhere((d) => d.shipmentId == shipment.id);
    final done = await LocalHuberStore.completeWithPod(delivery.id);
    expect(done.status, 'delivered');
    expect(LocalHuberStore.getShipment(shipment.id)?.status, 'delivered');
    expect(LocalHuberStore.getOrder(order.id)?.status, 'delivered');
  });

  test('unpaid orders cannot skip to processing, fulfilled, or shipped', () async {
    await LocalHuberStore.saveOrder(unpaidOrder());

    await expectLater(
      LocalHuberStore.updateOrderStatus('ord_unpaid_1', 'processing'),
      throwsA(
        isA<StateError>().having(
          (e) => e.message,
          'message',
          contains('Unpaid orders can only be marked paid or cancelled'),
        ),
      ),
    );
    await expectLater(
      LocalHuberStore.updateOrderStatus('ord_unpaid_1', 'fulfilled'),
      throwsA(isA<StateError>()),
    );
    await expectLater(
      LocalHuberStore.updateOrderStatus('ord_unpaid_1', 'shipped'),
      throwsA(isA<StateError>()),
    );
    expect(LocalHuberStore.getOrder('ord_unpaid_1')?.status, 'pending_payment');
  });

  test('unpaid orders can be marked paid, then processing for fulfillment',
      () async {
    await LocalHuberStore.saveOrder(unpaidOrder());
    final paid =
        await LocalHuberStore.updateOrderStatus('ord_unpaid_1', 'paid');
    expect(paid.status, 'paid');
    final processing =
        await LocalHuberStore.updateOrderStatus('ord_unpaid_1', 'processing');
    expect(processing.status, 'processing');
  });

  test('cancelled orders cannot be reopened as paid', () async {
    await LocalHuberStore.saveOrder(
      unpaidOrder().copyWith(status: 'cancelled'),
    );
    await expectLater(
      LocalHuberStore.updateOrderStatus('ord_unpaid_1', 'paid'),
      throwsA(
        isA<StateError>().having(
          (e) => e.message,
          'message',
          contains('Cancelled orders cannot be reopened'),
        ),
      ),
    );
    expect(LocalHuberStore.getOrder('ord_unpaid_1')?.status, 'cancelled');
  });

  test('seller dropdown does not offer fulfillment on unpaid orders', () {
    expect(
      Order.selectableStatuses('pending_payment'),
      ['pending_payment', 'paid', 'cancelled'],
    );
    expect(Order.selectableStatuses('cancelled'), ['cancelled']);
    expect(
      Order.selectableStatuses('paid'),
      containsAll(['paid', 'processing', 'shipped', 'delivered', 'cancelled']),
    );
  });
}
