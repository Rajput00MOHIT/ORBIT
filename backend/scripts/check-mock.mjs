import assert from 'node:assert/strict';
export async function checkMock(app, password) {
  const api = async (path, token, body, method = body ? 'POST' : 'GET', key) => {
    const res = await app.inject({
      url: '/api/v1/' + path,
      method,
      headers: {
        ...(body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(key ? { 'idempotency-key': key } : {}),
      },
      ...(body ? { payload: body } : {}),
    });
    const json = await res.json();
    if (res.statusCode >= 400 || !json.success)
      throw Error(path + ' ' + res.statusCode + ' ' + json.error?.message);
    assert.equal(res.headers['x-orbit-mode'], 'mock');
    console.log('PASS', method, path.split('?')[0]);
    return json.data;
  };
  const { scenario } = (await app.inject({ url: '/__orbit/mock' })).json();
  if (scenario === 'empty') {
    const [store] = await api('buyer/stores');
    const home = await api('buyer/home?warehouseId=' + store.id);
    assert.equal(home.bestsellers.length + home.offers.length, 0);
    console.log('PASS empty catalog');
    return;
  }
  if (scenario === 'slow') {
    const start = Date.now();
    await api('buyer/stores');
    assert.ok(Date.now() - start >= 1100);
    console.log('PASS delayed response');
    return;
  }
  const login = async (name) =>
    (await api('auth/login', null, { email: name + '@ops.local', password })).bearerToken;
  const admin = await login('admin'),
    seller = await login('seller'),
    manager = await login('manager');
  await api('auth/me', admin);
  const profile = await api('seller/profile', seller);
  assert.ok(profile.seller && Array.isArray(profile.categories));
  if (scenario === 'stock-error') {
    await assert.rejects(api('seller/inventory', seller), /503/);
    console.log('PASS inventory failure');
    return;
  }
  for (const path of ['inventory', 'inventory/expiry', 'products', 'asns', 'team', 'settlements']) {
    const rows = await api('seller/' + path, seller);
    assert.ok(Array.isArray(rows), 'Unexpected seller ' + path + ' response');
  }
  const riderPhone = '9880112233';
  const { devOtp: riderOtp } = await api('rider/auth/otp', null, { phone: riderPhone });
  const { accessToken: rider, subjectId: riderId } = await api('rider/auth/verify', null, {
    phone: riderPhone,
    otp: riderOtp,
    platform: 'android',
  });
  await api('rider/deliveries', rider);
  const [store] = await api('buyer/stores');
  const svc = await api('buyer/serviceability?lat=' + store.lat + '&lng=' + store.lng);
  assert.equal(svc.store.storeId, store.id);
  const home = await api('buyer/home?warehouseId=' + store.id);
  const item = home.bestsellers[0];
  assert.ok(item, 'No products on home');
  const phone = '9876543210';
  const { devOtp: otp } = await api('buyer/auth/otp', null, { phone });
  const { accessToken: buyer } = await api('buyer/auth/verify', null, { phone, otp });
  const reviews = 'buyer/products/' + item.id + '/reviews';
  const posted = await api(reviews, buyer, { rating: 4, comment: 'Mock review' });
  assert.ok(posted.some((row) => row.comment === 'Mock review'));
  assert.equal((await api(reviews)).length, posted.length);
  const tickets = await api('buyer/support/tickets', buyer, {
    subject: 'Local support',
    category: 'Orders',
    description: 'Order help requested',
  });
  assert.ok(tickets.length);
  const wish = await api('buyer/wishlist/toggle', buyer, { productId: item.id });
  assert.ok(wish.wishlisted && wish.items.some((row) => row.id === item.id));
  const addr = await api('buyer/addresses', buyer, {
    label: 'Home',
    flatFloor: '12',
    addressLine: 'Mock Street, Indiranagar',
    city: store.city,
    pincode: store.postalCode,
    lat: store.lat,
    lng: store.lng,
    receiverName: 'Test Buyer',
    receiverPhone: phone,
    isDefault: true,
  });
  const cart = await api(
    'buyer/cart',
    buyer,
    { warehouseId: store.id, items: [{ productId: item.id, qty: 5 }], couponCode: null },
    'PUT',
  );
  assert.equal(cart.items.length, 1);
  const body = { addressId: addr.id, paymentMode: 'cod', tipInr: 0 };
  await assert.rejects(
    api(
      'buyer/checkout',
      buyer,
      { ...body, paymentMode: 'prepaid' },
      'POST',
      'local-no-provider-01',
    ),
    /400/,
  );
  const order = await api('buyer/checkout', buyer, body, 'POST', 'local-replay-check-01');
  assert.ok(order.orderId);
  const again = await api('buyer/checkout', buyer, body, 'POST', 'local-replay-check-01');
  assert.equal(again.orderId, order.orderId);
  const board = await api('store/orders/board?storeId=' + store.id, manager);
  assert.ok(board.some((x) => x.id === order.orderId));
  await api('buyer/orders/' + order.orderId, buyer);
  const orders = await api('seller/orders', seller);
  assert.ok(orders.lines.some((x) => x.orderNumber === order.orderNumber));
  const id = order.orderId;
  const url = 'store/orders/' + id;
  await api(url + '/accept', manager, {});
  const [line] = await api('store/pick-tasks/' + id, manager);
  await api('store/pick-tasks/' + id + '/scan', manager, {
    lineId: line.id,
    scannedLocationCode: line.locationCode,
    scannedEanOrSku: line.skuCode,
    scannedBatchNumber: line.batchNumber,
    qtyPicked: line.qtyOrdered,
    verificationMethod: 'scan',
  });
  await api(url + '/pack', manager, { bagCount: 1 });
  await api(url + '/assign-rider', manager, { riderId });
  await api('rider/deliveries/' + id + '/pickup-scan', rider, { bagNumber: 1 });
  const detail = await api('buyer/orders/' + id, buyer);
  await api('rider/deliveries/' + id + '/deliver', rider, {
    otp: detail.deliveryOtp,
    codCollectedInr: detail.bill.grandTotalInr,
  });
  assert.equal((await api('buyer/orders/' + id, buyer)).status, 'delivered');
  console.log('PASS shared COD journey');
}
