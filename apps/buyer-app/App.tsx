import {target} from '../apiTarget';
import {useAutoOtaUpdate} from '../useAutoOtaUpdate';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiRequest, setAuthRefreshHandler } from './src/api';
import { BRAND_CONFIG } from './src/config/brand';
import { STRINGS } from './src/i18n';
import { COLORS, RADIUS, styles } from './src/theme';
import { authStorage } from './src/services/authStorage';
import { localStore } from './src/services/localStore';
import { HeaderBar } from './src/components/HeaderBar';
import { OfflineBanner } from './src/components/OfflineBanner';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { Toast, ToastKind } from './src/components/Toast';
import { ProductDetailModal } from './src/components/ProductDetailModal';
import { CartCheckoutModal } from './src/components/CartCheckoutModal';
import { OrderTrackingModal } from './src/components/OrderTrackingModal';
import { GeoCandidate, LocationModal } from './src/components/LocationModal';
import { NotificationsModal } from './src/components/NotificationsModal';
import { OnboardingScreen } from './src/screens/OnboardingScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { CategoriesScreen } from './src/screens/CategoriesScreen';
import { SearchModal } from './src/screens/SearchScreen';
import { OrdersScreen } from './src/screens/OrdersScreen';
import { AccountScreen } from './src/screens/AccountScreen';
import {
  BuyerAddress,
  BuyerOrderDetail,
  BuyerOrderSummary,
  BuyerProfile,
  BuyerWallet,
  CartSummary,
  CategoryItem,
  CouponOffer,
  NotificationItem,
  ProductDetail,
  ProductItem,
  StoreMatch,
  SupportTicket,
  TabKey,
} from './src/types';

import { EMPTY_CART, computeLocalCart } from './src/services/cartPreview';

function BuyerAppShell() {
  const insets = useSafeAreaInsets();
  const [splashDone, setSplashDone] = useState(false);

  // Auth
  const [token, setToken] = useState<string | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const t = STRINGS[lang];

  // Navigation & Modals
  const [tab, setTab] = useState<TabKey>('home');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInitQuery, setSearchInitQuery] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const checkoutAttemptRef = useRef<{ signature: string; key: string } | null>(null);
  const [locationOpen, setLocationOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<ProductDetail | ProductItem | null>(null);
  const [activeOrder, setActiveOrder] = useState<BuyerOrderDetail | null>(null);

  // Location & Store
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationLabel, setLocationLabel] = useState('Choose delivery location');
  const [store, setStore] = useState<StoreMatch | null>(null);

  // Catalog & Data
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null);
  const [allProducts, setAllProducts] = useState<ProductItem[]>([]);
  const [liveCoupons, setLiveCoupons] = useState<CouponOffer[]>([]);

  // Cart
  const [cart, setCart] = useState<CartSummary>(EMPTY_CART);
  const [localItems, setLocalItems] = useState<Array<{ product: ProductItem; qty: number }>>([]);
  const [couponCode, setCouponCode] = useState('');

  // Account, Orders, Engagement
  const [profile, setProfile] = useState<BuyerProfile | null>(null);
  const [addresses, setAddresses] = useState<BuyerAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [orders, setOrders] = useState<BuyerOrderSummary[]>([]);
  const [wallet, setWallet] = useState<BuyerWallet | null>(null);

  // Local Persistence State
  const [wishlist, setWishlist] = useState<ProductItem[]>([]);
  const [savedForLater, setSavedForLater] = useState<ProductItem[]>(() => localStore.getSavedForLater());
  const [recentlyViewed, setRecentlyViewed] = useState<ProductItem[]>(() => localStore.getRecentlyViewed());
  const [recentSearches, setRecentSearches] = useState<string[]>(() => localStore.getRecentSearches());
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loyaltyPoints, setLoyaltyPoints] = useState<number>(0);
  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>([]);

  // Toast
  const [toast, setToast] = useState<{ msg: string; kind: ToastKind } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string, kind: ToastKind = 'success') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ msg, kind });
    toastTimer.current = setTimeout(() => setToast(null), 2400);
  }, []);

  const loadCatalogForStore = useCallback(async (lat: number, lng: number, pincode?: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ lat: String(lat), lng: String(lng) });
      if (pincode) qs.set('pincode', pincode);
      const svc = await apiRequest<{ serviceable: boolean; store: StoreMatch | null }>(
        `/buyer/serviceability?${qs.toString()}`,
      );
      setLiveCoupons([]);
      setStore(svc.store);
      if (!svc.serviceable || !svc.store) {
        setCategories([]);
        setAllProducts([]);
        return;
      }

      const [catsRaw, homeRes, couponsRes] = await Promise.all([
        apiRequest<CategoryItem[]>(`/buyer/categories?warehouseId=${svc.store.storeId}`),
        apiRequest<{
          categories: CategoryItem[];
          bestsellers: ProductItem[];
          offers: ProductItem[];
          buyAgain: ProductItem[];
        }>(`/buyer/home?warehouseId=${svc.store.storeId}`),
        apiRequest<CouponOffer[]>(`/buyer/coupons?warehouseId=${svc.store.storeId}`).catch(() => [] as CouponOffer[]),
      ]);
      setLiveCoupons(Array.isArray(couponsRes) ? couponsRes : []);

      const activeCats = (Array.isArray(catsRaw) ? catsRaw : []).filter(
        (c) => (c.liveProductCount ?? 0) > 0,
      );
      const cats = activeCats.length > 0 ? activeCats : homeRes.categories ?? [];
      setCategories(cats);
      if (cats[0] && !activeCategoryId) {
        setActiveCategoryId(cats[0].id);
      }

      const byId = new Map<string, ProductItem>();
      [...(homeRes.offers ?? []), ...(homeRes.bestsellers ?? []), ...(homeRes.buyAgain ?? [])].forEach((p) => {
        byId.set(p.id, p);
      });
      // Render home products immediately (no 20-request tunnel storm on initial load)
      setAllProducts(Array.from(byId.values()));
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Unable to reach store', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeCategoryId, showToast]);

  const fetchCategoryProducts = useCallback(async (catId: string) => {
    setActiveCategoryId(catId);
    if (!store?.storeId) return;
    try {
      const items = await apiRequest<ProductItem[]>(
        `/buyer/categories/${catId}/products?warehouseId=${store.storeId}`,
      );
      if (Array.isArray(items) && items.length > 0) {
        setAllProducts((prev) => {
          const map = new Map<string, ProductItem>();
          prev.forEach((p) => map.set(p.id, p));
          items.forEach((p) => map.set(p.id, p));
          return Array.from(map.values());
        });
      }
    } catch {
      // Keep existing loaded products if network is flaky
    }
  }, [store?.storeId]);

  const detectGpsAndBoot = useCallback(async () => {
    try {
      if (target.mock) {
        const [fixture] = await apiRequest<Array<{lat:number;lng:number;city:string;postalCode:string}>>('/buyer/stores');
        if (!fixture) throw Error('No mock store');
        setCoords({lat:fixture.lat,lng:fixture.lng});
        setLocationLabel(fixture.city + ' ' + fixture.postalCode + ' · Mock');
        await loadCatalogForStore(fixture.lat,fixture.lng,fixture.postalCode);
        return;
      }
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status === 'granted') {
        const lastKnown = await Location.getLastKnownPositionAsync().catch(() => null);
        const pos = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
        ]);
        const chosen = pos ?? lastKnown;
        if (chosen) {
          const { latitude, longitude } = chosen.coords;
          setCoords({ lat: latitude, lng: longitude });
          const rev = await apiRequest<{ displayName?: string }>(
            `/buyer/geo/reverse?lat=${latitude}&lng=${longitude}`,
          ).catch(() => null);
          if (rev?.displayName) {
            setLocationLabel(rev.displayName.split(',').slice(0, 3).join(','));
          }
          await loadCatalogForStore(latitude, longitude);
          return;
        }
      }
    } catch {
      showToast('Location unavailable. Choose an area or retry.', 'error');
    }
    setLoading(false);
    setLocationOpen(true);
  }, [loadCatalogForStore, showToast]);

  useEffect(() => {
    let mounted = true;
    const splashTimer = setTimeout(() => setSplashDone(true), 1000);

    setAuthRefreshHandler(async () => {
      const stored = await authStorage.loadTokens();
      if (!stored?.refreshToken) return null;
      try {
        const refreshed = await apiRequest<{ accessToken: string; refreshToken?: string }>(
          '/buyer/auth/refresh',
          {
            method: 'POST',
            body: { refreshToken: stored.refreshToken },
          },
        );
        await authStorage.saveTokens(refreshed.accessToken, refreshed.refreshToken ?? stored.refreshToken);
        if (mounted) setToken(refreshed.accessToken);
        return refreshed.accessToken;
      } catch {
        await authStorage.clearTokens();
        if (mounted) {
          setToken(null);
          setProfile(null);
        }
        return null;
      }
    });

    void (async () => {
      await localStore.hydrate();
      if (mounted) {

        setSavedForLater(localStore.getSavedForLater());
        setRecentlyViewed(localStore.getRecentlyViewed());
        setRecentSearches(localStore.getRecentSearches());
        setLang(localStore.getLanguage());
      }
      const stored = await authStorage.loadTokens();
      if (stored?.accessToken && mounted) {
        setToken(stored.accessToken);
        await loadAccountData(stored.accessToken);
      }
      await detectGpsAndBoot();
    })();

    return () => {
      mounted = false;
      clearTimeout(splashTimer);
      setAuthRefreshHandler(null);
    };
  }, []);

  const loadAccountData = useCallback(async (authToken: string) => {
    try {
      const [prof, addrs, ords, wal, wish, tickets, notifs, loyalty] = await Promise.all([
        apiRequest<BuyerProfile>('/buyer/profile', { token: authToken }),
        apiRequest<BuyerAddress[]>('/buyer/addresses', { token: authToken }),
        apiRequest<BuyerOrderSummary[]>('/buyer/orders', { token: authToken }),
        apiRequest<BuyerWallet>('/buyer/wallet', { token: authToken }),
        apiRequest<ProductItem[]>('/buyer/wishlist', { token: authToken }).catch(() => null),
        apiRequest<SupportTicket[]>('/buyer/support/tickets', { token: authToken }).catch(() => null),
        apiRequest<NotificationItem[]>('/buyer/notifications', { token: authToken }).catch(() => null),
        apiRequest<{ points: number }>('/buyer/loyalty', { token: authToken }).catch(() => null),
      ]);
      const addrList = Array.isArray(addrs) ? addrs : [];
      setProfile(prof);
      setAddresses(addrList);
      const def = addrList.find((a) => a.isDefault) ?? addrList[0] ?? null;
      if (def) setSelectedAddressId(def.id);
      setOrders(Array.isArray(ords) ? ords : []);
      setWallet(wal);
      if (Array.isArray(wish)) setWishlist(wish);
      if (Array.isArray(tickets)) setSupportTickets(tickets);
      if (Array.isArray(notifs)) setNotifications(notifs);
      if (loyalty && loyalty.points >= 0) setLoyaltyPoints(loyalty.points);
    } catch {
      // ignore partial failures
    }
  }, []);

  const quoteReady = useRef(false);
  const quoteSequence = useRef(0);
  const syncCartWithServer = useCallback(
    async (
      nextItems: Array<{ product: ProductItem; qty: number }>,
      nextCoupon: string,
      authToken: string | null = token,
    ) => {
      const seq = ++quoteSequence.current;
      quoteReady.current = false;
      setLocalItems(nextItems);
      if (!authToken || !store) {
        setCart(computeLocalCart(nextItems, store?.storeId ?? null));
        return;
      }
      try {
        const updated = await apiRequest<CartSummary>('/buyer/cart', {
          method: 'PUT',
          token: authToken,
          body: {
            warehouseId: store.storeId,
            items: nextItems.filter((i) => i.qty > 0).map((i) => ({ productId: i.product.id, qty: i.qty })),
            couponCode: nextCoupon || null,
          },
        });
        if (seq !== quoteSequence.current) return;
        quoteReady.current = true;
        setCart(updated);
      } catch {
        if (seq !== quoteSequence.current) return;
        showToast('Cart not synced. Retry before checkout.', 'error');
        setCart(computeLocalCart(nextItems, store.storeId));
      }
    },
    [store, token],
  );

  const qtyFor = useCallback(
    (productId: string) => cart.items.find((i) => i.productId === productId)?.qty ?? 0,
    [cart.items],
  );

  const updateProductQty = useCallback(
    (product: ProductItem, nextQty: number) => {
      const capped = Math.max(0, Math.min(nextQty, product.availableQty, product.maxOrderQty || 99));
      const exists = localItems.find((i) => i.product.id === product.id);
      const nextList = exists
        ? localItems
            .map((i) => (i.product.id === product.id ? { ...i, qty: capped } : i))
            .filter((i) => i.qty > 0)
        : capped > 0
          ? [...localItems, { product, qty: capped }]
          : localItems;

      if (capped > (exists?.qty ?? 0)) {
        showToast(`Added ${product.name} to cart`);
      }
      void syncCartWithServer(nextList, couponCode);
    },
    [localItems, couponCode, syncCartWithServer, showToast],
  );

  const openProduct = useCallback(
    async (item: ProductItem) => {
      setSelectedProduct(item);
      setRecentlyViewed(localStore.pushRecentlyViewed(item));
      if (store) {
        try {
          const full = await apiRequest<ProductDetail>(
            `/buyer/products/${item.id}?warehouseId=${store.storeId}`,
          );
          setSelectedProduct(full);
        } catch {
          // keep summary
        }
      }
    },
    [store],
  );

  useEffect(() => {
    if (!token) {
      setWishlist([]);setSupportTickets([]);setNotifications([]);setLoyaltyPoints(0);
      setOrders([]);setAddresses([]);setSelectedAddressId(null);setWallet(null);
    }
  }, [token]);
  const handleToggleWishlist = useCallback(async (item: ProductItem) => {
    if (!token) {showToast('Sign in to save items','info');return;}
    try {
      const res=await apiRequest<{wishlisted:boolean;items:ProductItem[]}>('/buyer/wishlist/toggle',{method:'POST',token,body:{productId:item.id}});
      setWishlist(res.items);
      showToast(res.wishlisted ? 'Saved to wishlist' : 'Removed from wishlist','info');
    } catch {showToast('Wishlist could not be updated. Retry.', 'error');}
  }, [token,showToast]);

  async function submitTicket(category: string, subject: string, description: string) {
    if (!token) {showToast('Sign in to contact support','error');return false;}
    try {
      const rows=await apiRequest<SupportTicket[]>('/buyer/support/tickets',{method:'POST',token,body:{category,subject,description}});
      setSupportTickets(rows);
      showToast('Support ticket created');
      return true;
    } catch(e) {showToast(e instanceof Error ? e.message : 'Ticket not submitted','error');return false;}
  }
  const wishlistIds = useMemo(() => new Set(wishlist.map((w) => w.id)), [wishlist]);
  const unreadNotifs = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);
  const totalCartUnits = useMemo(() => cart.items.reduce((acc, i) => acc + i.qty, 0), [cart.items]);

  if (!splashDone) {
    return (
      <View style={s.splash}>
        <View style={s.splashLogo}>
          <Ionicons name="flash" size={44} color="#FFFFFF" />
        </View>
        <Text style={s.splashTitle}>{BRAND_CONFIG.appName}</Text>
        <Text style={s.splashSub}>{BRAND_CONFIG.tagline}</Text>
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: 22 }} />
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <StatusBar style="dark" />

      {/* Top Sticky Header */}
      <OfflineBanner />
      <HeaderBar
        store={store}
        locationLabel={locationLabel}
        unreadNotifications={unreadNotifs}
        minsLabel={t.mins}
        searchPlaceholder={t.searchPlaceholder}
        onOpenLocation={() => setLocationOpen(true)}
        onOpenNotifications={() => setNotificationsOpen(true)}
        onOpenAccount={() => setTab('account')}
        onOpenSearch={() => {
          setSearchInitQuery('');
          setSearchOpen(true);
        }}
      />

      {/* Active Tab Content */}
      <View style={{ flex: 1 }}>
        {tab === 'home' ? (
          <HomeScreen
            coupons={liveCoupons}
            onCoupon={(code) => {
              setCouponCode(code);
              void syncCartWithServer(localItems,code);
              setCartOpen(true);
            }}
            store={store}
            loading={loading}
            refreshing={refreshing}
            categories={categories}
            allProducts={allProducts}
            recentlyViewed={recentlyViewed}
            wishlistIds={wishlistIds}
            qtyFor={qtyFor}
            onRefresh={async () => {
              setRefreshing(true);
              if (coords) await loadCatalogForStore(coords.lat, coords.lng); else setLocationOpen(true);
              setRefreshing(false);
            }}
            onSelectCategory={(catId) => {
              void fetchCategoryProducts(catId);
              setTab('categories');
            }}
            onOpenSearchWithQuery={(q) => {
              setSearchInitQuery(q);
              setSearchOpen(true);
            }}
            onOpenProduct={openProduct}
            onAdd={(item) => updateProductQty(item, 1)}
            onInc={(item) => updateProductQty(item, qtyFor(item.id) + 1)}
            onDec={(item) => updateProductQty(item, qtyFor(item.id) - 1)}
            onToggleWishlist={handleToggleWishlist}
            onJoinWaitlist={async (phoneInput, pincodeInput) => {
              const digits = phoneInput.replace(/\D/g, '').slice(-10);
              if (digits.length !== 10) {
                showToast('Enter a valid 10-digit mobile number', 'error');
                return;
              }
              const pin = pincodeInput.trim() || '452010';
              try {
                await apiRequest('/buyer/waitlist', {
                  method: 'POST',
                  body: {
                    phone: `+91${digits}`,
                    pincode: pin,
                    lat: coords?.lat,
                    lng: coords?.lng,
                  },
                });
                showToast('Added to launch waitlist!');
              } catch (e) {
                showToast(e instanceof Error ? e.message : 'Unable to join waitlist', 'error');
              }
            }}
            onChangeLocation={() => setLocationOpen(true)}
          />
        ) : null}

        {tab === 'categories' ? (
          <CategoriesScreen
            categories={categories}
            activeCategoryId={activeCategoryId}
            products={allProducts}
            wishlistIds={wishlistIds}
            qtyFor={qtyFor}
            onSelectCategory={(catId) => void fetchCategoryProducts(catId)}
            onOpenProduct={openProduct}
            onAdd={(item) => updateProductQty(item, 1)}
            onInc={(item) => updateProductQty(item, qtyFor(item.id) + 1)}
            onDec={(item) => updateProductQty(item, qtyFor(item.id) - 1)}
            onToggleWishlist={handleToggleWishlist}
          />
        ) : null}

        {tab === 'orders' ? (
          <OrdersScreen
            orders={orders}
            isAuthenticated={Boolean(token)}
            refreshing={refreshing}
            onRefresh={async () => {
              if (!token) return;
              setRefreshing(true);
              await loadAccountData(token);
              setRefreshing(false);
            }}
            onOpenOrder={async (orderId) => {
              if (!token) return;
              const detail = await apiRequest<BuyerOrderDetail>(`/buyer/orders/${orderId}`, { token });
              setActiveOrder(detail);
            }}
            onReorder={async (orderId) => {
              if (!token) return;
              const detail = await apiRequest<BuyerOrderDetail>(`/buyer/orders/${orderId}`, { token });
              const next = [...localItems];
              detail.lines.forEach((line) => {
                const prod = allProducts.find((p) => p.id === line.productId);
                if (prod && prod.availableQty > 0) {
                  const ex = next.find((n) => n.product.id === prod.id);
                  if (ex) ex.qty = Math.min(prod.availableQty, ex.qty + line.qty);
                  else next.push({ product: prod, qty: Math.min(prod.availableQty, line.qty) });
                }
              });
              await syncCartWithServer(next, couponCode);
              setCartOpen(true);
            }}
            onRequireLogin={() => setLoginModalOpen(true)}
            onBrowseHome={() => setTab('home')}
          />
        ) : null}

        {tab === 'account' ? (
          <AccountScreen
            isAuthenticated={Boolean(token)}
            profile={profile}
            wallet={wallet}
            addresses={addresses}
            wishlist={wishlist}
            loyaltyPoints={loyaltyPoints}
            supportTickets={supportTickets}
            coupons={liveCoupons}
            qtyFor={qtyFor}
            onRequireLogin={() => setLoginModalOpen(true)}
            onSaveProfile={async (name, email) => {
              if (!token) return;
              const updated = await apiRequest<BuyerProfile>('/buyer/profile', {
                method: 'PATCH',
                token,
                body: { name, email: email || null },
              });
              setProfile(updated);
              showToast('Profile updated');
            }}
            onToggleLanguage={async (nextLang) => {
              setLang(localStore.setLanguage(nextLang));
              if (token) {
                const updated = await apiRequest<BuyerProfile>('/buyer/profile', {
                  method: 'PATCH',
                  token,
                  body: { preferredLanguage: nextLang },
                });
                setProfile(updated);
              }
              showToast(`Language switched to ${nextLang === 'hi' ? 'हिन्दी' : 'English'}`, 'info');
            }}
            onOpenAddresses={() => setLocationOpen(true)}
            onOpenNotifications={() => setNotificationsOpen(true)}
            onOpenOrders={() => setTab('orders')}
            onOpenProduct={openProduct}
            onAdd={(item) => updateProductQty(item, 1)}
            onInc={(item) => updateProductQty(item, qtyFor(item.id) + 1)}
            onDec={(item) => updateProductQty(item, qtyFor(item.id) - 1)}
            onToggleWishlist={handleToggleWishlist}
            onCreateTicket={submitTicket}
            onDeleteAccount={async () => {
              if (!token) return;
              await apiRequest('/buyer/account/delete', { method: 'POST', token, body: {} });
              await authStorage.clearTokens();
              setToken(null);
              setProfile(null);
              showToast('Account deletion requested', 'info');
            }}
            onLogout={() => {
              void authStorage.clearTokens();
              setToken(null);
              setProfile(null);
              setOrders([]);
              setWallet(null);
              showToast('Logged out', 'info');
            }}
            onCopyCoupon={(code) => {
              setCouponCode(code);
              void syncCartWithServer(localItems, code);
              setCartOpen(true);
              showToast(`Coupon ${code} ready in cart`);
            }}
          />
        ) : null}
      </View>

      {/* Persistent Floating Cart Bar */}
      {totalCartUnits > 0 ? (
        <TouchableOpacity
          style={[s.floatingCart, { bottom: 64 + insets.bottom }]}
          activeOpacity={0.92}
          onPress={() => setCartOpen(true)}
        >
          <View>
            <Text style={s.cartCount}>
              {totalCartUnits} {totalCartUnits === 1 ? 'item' : 'items'} • ₹{cart.bill.grandTotalInr}
            </Text>
            <Text style={s.cartSub}>
              {cart.bill.deliveryFeeInr === 0 ? 'FREE delivery unlocked' : 'Tap to review cart & offers'}
            </Text>
          </View>
          <View style={s.cartCta}>
            <Text style={s.cartCtaTxt}>{t.viewCart}</Text>
            <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />
          </View>
        </TouchableOpacity>
      ) : null}

      {/* 4-Tab Bottom Navigation */}
      <View style={[styles.tabBar, { paddingBottom: Math.max(8, insets.bottom) }]}>
        {(
          [
            ['home', t.home, 'home', 'home-outline'],
            ['categories', t.categories, 'grid', 'grid-outline'],
            ['orders', t.orders, 'receipt', 'receipt-outline'],
            ['account', t.account, 'person', 'person-outline'],
          ] as const
        ).map(([key, label, activeIcon, idleIcon]) => {
          const active = tab === key;
          return (
            <TouchableOpacity key={key} style={styles.tabItem} onPress={() => setTab(key)}>
              <Ionicons
                name={active ? activeIcon : idleIcon}
                size={22}
                color={active ? COLORS.primary : COLORS.textSecondary}
              />
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Modals */}
      <SearchModal
        visible={searchOpen}
        initialQuery={searchInitQuery}
        allProducts={allProducts}
        categories={categories}
        recentSearches={recentSearches}
        wishlistIds={wishlistIds}
        qtyFor={qtyFor}
        onClose={() => setSearchOpen(false)}
        onSearchSubmit={(q) => setRecentSearches(localStore.pushRecentSearch(q))}
        onClearHistory={() => setRecentSearches(localStore.clearRecentSearches())}
        onOpenProduct={(item) => {
          setSearchOpen(false);
          openProduct(item);
        }}
        onAdd={(item) => updateProductQty(item, 1)}
        onInc={(item) => updateProductQty(item, qtyFor(item.id) + 1)}
        onDec={(item) => updateProductQty(item, qtyFor(item.id) - 1)}
        onToggleWishlist={handleToggleWishlist}
        onSelectCategory={(catId) => {
          void fetchCategoryProducts(catId);
          setTab('categories');
        }}
        remoteSearch={async (q) => {
          if (!store) return [];
          const res = await apiRequest<ProductItem[]>(
            `/buyer/search?warehouseId=${store.storeId}&q=${encodeURIComponent(q)}`,
          );
          return Array.isArray(res) ? res : [];
        }}
      />

      <ProductDetailModal
        token={token}
        key={selectedProduct?.id}
        visible={selectedProduct !== null}
        product={selectedProduct}
        allProducts={allProducts}
        slaMinutes={store?.slaMinutes ?? 15}
        isWishlisted={selectedProduct ? wishlistIds.has(selectedProduct.id) : false}
        wishlistIds={wishlistIds}
        qtyFor={qtyFor}
        onClose={() => setSelectedProduct(null)}
        onSelectProduct={openProduct}
        onAdd={(item) => updateProductQty(item, 1)}
        onInc={(item) => updateProductQty(item, qtyFor(item.id) + 1)}
        onDec={(item) => updateProductQty(item, qtyFor(item.id) - 1)}
        onToggleWishlist={handleToggleWishlist}
        onReportIssue={(item, msg) => { void submitTicket('Product Catalog', 'Issue with ' + item.name, msg); }}
      />

      <CartCheckoutModal
        visible={cartOpen}
        cart={cart}
        allProducts={allProducts}
        savedForLater={savedForLater}
        addresses={addresses}
        selectedAddressId={selectedAddressId}
        couponCode={couponCode}
        coupons={liveCoupons}
        slaMinutes={store?.slaMinutes ?? 15}
        storeLabel={store ? `${store.code} • ${store.name}` : undefined}
        isAuthenticated={Boolean(token)}
        walletBalanceInr={wallet?.balanceInr ?? 0}
        onClose={() => setCartOpen(false)}
        onUpdateQty={(productId, qty) => {
          const prod = allProducts.find((p) => p.id === productId) ?? localItems.find((i) => i.product.id === productId)?.product;
          if (prod) updateProductQty(prod, qty);
        }}
        onSaveForLater={(productId) => {
          const prod = allProducts.find((p) => p.id === productId);
          if (prod) {
            setSavedForLater(localStore.addSavedForLater(prod));
            updateProductQty(prod, 0);
            showToast('Saved for later', 'info');
          }
        }}
        onMoveToCart={(item) => {
          setSavedForLater(localStore.removeSavedForLater(item.id));
          updateProductQty(item, 1);
        }}
        onAddProduct={(item) => updateProductQty(item, 1)}
        onApplyCoupon={(code) => {
          setCouponCode(code);
          void syncCartWithServer(localItems, code);
          showToast(code ? `Applied coupon ${code}` : 'Coupon removed', 'info');
        }}
        onSelectAddress={setSelectedAddressId}
        onOpenAddressModal={() => {
          setCartOpen(false);
          setLocationOpen(true);
        }}
        onRequireLogin={() => {
          setCartOpen(false);
          setLoginModalOpen(true);
        }}
        onPlaceOrder={async ({ paymentMode, instructions, tipInr }) => {
          if (!token || !store) return null;
          if (!selectedAddressId) {
            setCartOpen(false);
            setLocationOpen(true);
            showToast('Please add or select a delivery address before placing your order.', 'info');
            return null;
          }

          if (paymentMode !== 'COD') throw Error('Online payments are unavailable.');
          if (!quoteReady.current || cart.warehouseId !== store.storeId) {
            await syncCartWithServer(localItems, couponCode);
            throw Error(quoteReady.current ? 'Cart refreshed. Review the total and confirm.' : 'Unable to verify the total. Retry.');
          }
          const attemptScope = profile?.id ?? 'default';
          const attemptSig = JSON.stringify({
            buyer: attemptScope,
            addressId: selectedAddressId,
            paymentMode,
            couponCode: couponCode || '',
            tipInr,
            items: cart.items.map((i) => [i.productId, i.qty]),
          });
          // B2: Load durable attempt from AsyncStorage so retries survive app kill/restart
          let attempt = checkoutAttemptRef.current;
          if (!attempt || attempt.signature !== attemptSig) {
            const persisted = await localStore.getCheckoutAttempt(attemptScope);
            if (persisted && persisted.signature === attemptSig) {
              attempt = { signature: persisted.signature, key: persisted.key };
            } else {
              attempt = {
                signature: attemptSig,
                key: `qc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              };
              await localStore.saveCheckoutAttempt(attemptScope, {
                signature: attempt.signature,
                key: attempt.key,
                createdAt: new Date().toISOString(),
              });
            }
            checkoutAttemptRef.current = attempt;
          }
          const idempotencyKey = attempt.key;
          const res = await apiRequest<{
            orderId: string;
            orderNumber: string;
            paymentMode: 'prepaid' | 'cod';
            gatewayOrderId: string | null;
          }>(
            '/buyer/checkout',
            {
              method: 'POST',
              token,
              headers: { 'Idempotency-Key': idempotencyKey },
              body: {
                addressId: selectedAddressId,
                paymentMode: 'cod',
                couponCode: couponCode || undefined,
                tipInr,
                deliveryInstructions: instructions,
              },
            },
          );

          const detail = await apiRequest<BuyerOrderDetail>(`/buyer/orders/${res.orderId}`, { token });
          checkoutAttemptRef.current = null;
          await localStore.clearCheckoutAttempt(attemptScope);
          quoteReady.current = false;
          setLocalItems([]);
          setCouponCode('');
          setCart(EMPTY_CART);
          await loadAccountData(token);
          return detail;
        }}
        onTrackOrder={async (orderId) => {
          if (!token) return;
          const detail = await apiRequest<BuyerOrderDetail>(`/buyer/orders/${orderId}`, { token });
          setActiveOrder(detail);
        }}
      />

      <OrderTrackingModal
        visible={activeOrder !== null}
        order={activeOrder}
        onClose={() => setActiveOrder(null)}
        onRefresh={async () => {
          if (!token || !activeOrder) return;
          const detail = await apiRequest<BuyerOrderDetail>(`/buyer/orders/${activeOrder.id}`, { token });
          setActiveOrder(detail);
        }}
        onCancelOrder={async (orderId, reason) => {
          if (!token) return;
          await apiRequest(`/buyer/orders/${orderId}/cancel`, {
            method: 'POST',
            token,
            body: { reason },
          });
          const detail = await apiRequest<BuyerOrderDetail>(`/buyer/orders/${orderId}`, { token });
          setActiveOrder(detail);
          await loadAccountData(token);
          showToast('Order cancelled', 'info');
        }}
        onReportIssue={async (orderId, category, description) => {
          if (!token) return;
          const lower = category.toLowerCase();
          const issueType = lower.includes('wrong')
            ? 'wrong'
            : lower.includes('damag')
              ? 'damaged'
              : lower.includes('expir')
                ? 'expired'
                : 'missing';
          await apiRequest(`/buyer/orders/${orderId}/issues`, {
            method: 'POST',
            token,
            body: { issueType, description },
          });
          await loadAccountData(token);
          showToast('Issue submitted to support');
        }}
        onRateOrder={async (orderId, stars) => {
          if (!token) return;
          await apiRequest(`/buyer/orders/${orderId}/rating`, {
            method: 'POST',
            token,
            body: { stars },
          });
          const detail = await apiRequest<BuyerOrderDetail>(`/buyer/orders/${orderId}`, { token });
          setActiveOrder(detail);
          showToast(`Rated ${stars} stars — thank you!`);
        }}
        onRespondSubstitution={async (orderId, subId, decision) => {
          if (!token) return;
          await apiRequest(`/buyer/orders/${orderId}/substitutions/${subId}`, {
            method: 'POST',
            token,
            body: { decision },
          });
          const detail = await apiRequest<BuyerOrderDetail>(`/buyer/orders/${orderId}`, { token });
          setActiveOrder(detail);
          showToast(decision === 'accept' ? 'Substitution accepted' : 'Substitution rejected', 'info');
        }}
        onReorder={async (orderId) => {
          if (!activeOrder || activeOrder.id !== orderId) return;
          const next = [...localItems];
          activeOrder.lines.forEach((line) => {
            const prod = allProducts.find((p) => p.id === line.productId);
            if (prod && prod.availableQty > 0) {
              const ex = next.find((n) => n.product.id === prod.id);
              if (ex) ex.qty = Math.min(prod.availableQty, ex.qty + line.qty);
              else next.push({ product: prod, qty: Math.min(prod.availableQty, line.qty) });
            }
          });
          await syncCartWithServer(next, couponCode);
          setActiveOrder(null);
          setCartOpen(true);
        }}
      />

      <LocationModal
        visible={locationOpen}
        currentCoords={coords}
        currentLabel={locationLabel}
        store={store}
        addresses={addresses}
        selectedAddressId={selectedAddressId}
        isAuthenticated={Boolean(token)}
        onClose={() => setLocationOpen(false)}
        onUseGps={detectGpsAndBoot}
        onSearchGeo={async (q) => {
          const res = await apiRequest<GeoCandidate[]>(`/buyer/geo/search?q=${encodeURIComponent(q)}`);
          return Array.isArray(res) ? res : [];
        }}
        onPickCoords={async (lat, lng, label, pincode) => {
          setCoords({ lat, lng });
          setLocationLabel(label.split(',').slice(0, 3).join(','));
          await loadCatalogForStore(lat, lng, pincode);
          showToast('Delivery location updated');
        }}
        onSelectSavedAddress={async (addr) => {
          setSelectedAddressId(addr.id);
          setCoords({ lat: addr.lat, lng: addr.lng });
          setLocationLabel(`${addr.label}: ${addr.addressLine}`);
          await loadCatalogForStore(addr.lat, addr.lng, addr.pincode);
          showToast(`Delivering to ${addr.label}`);
        }}
        onSaveAddress={async (addr) => {
          if (!token) {
            showToast('Please login first to save an address', 'error');
            throw new Error('Login required to save addresses.');
          }
          try {
            if (!coords) throw Error('Choose a delivery pin before saving.');
            const {lat:saveLat,lng:saveLng} = coords;
            const created = await apiRequest<BuyerAddress>('/buyer/addresses', {
              method: 'POST',
              token,
              body: { ...addr, lat: saveLat, lng: saveLng, isDefault: addresses.length === 0 },
            });
            setAddresses((prev) => [created, ...prev]);
            setSelectedAddressId(created.id);
            setCoords({ lat: saveLat, lng: saveLng });
            await loadCatalogForStore(saveLat, saveLng, created.pincode);
            showToast('Address saved');
          } catch (e) {
            const msg = e instanceof Error ? e.message : 'Failed to save address';
            showToast(msg, 'error');
            throw e;
          }
        }}
        onDeleteAddress={async (id) => {
          if (!token) return;
          await apiRequest(`/buyer/addresses/${id}`, { method: 'DELETE', token });
          setAddresses((prev) => prev.filter((a) => a.id !== id));
          showToast('Address deleted', 'info');
        }}
      />

      <NotificationsModal
        visible={notificationsOpen}
        notifications={notifications}
        onClose={() => setNotificationsOpen(false)}
        onMarkRead={async (id) => {
          if (!token) return;
          try {
            await apiRequest(`/buyer/notifications/${id}/read`,{method:'POST',token});
            setNotifications(rows=>rows.map(n=>n.id===id?{...n,read:true}:n));
          } catch { showToast('Unable to update notifications','error'); }
        }}
        onMarkAllRead={async () => {
          if (!token) return;
          try {
            await apiRequest('/buyer/notifications/read-all',{method:'POST',token});
            setNotifications(rows=>rows.map(n=>({...n,read:true})));
          } catch { showToast('Unable to update notifications','error'); }
        }}
        onOpenOrder={async (orderId) => {
          if (!token) return;
          const detail = await apiRequest<BuyerOrderDetail>(`/buyer/orders/${orderId}`, { token });
          setActiveOrder(detail);
        }}
      />

      <Modal visible={loginModalOpen} animationType="slide" onRequestClose={() => setLoginModalOpen(false)}>
        <OnboardingScreen
          initialStage="phone"
          onRequestOtp={async (phone) => {
            const res = await apiRequest<{ devOtp?: string }>('/buyer/auth/otp', {
              method: 'POST',
              body: { phone },
            });
            return target.mock && res.devOtp ? { devOtpPreview: res.devOtp } : {};
          }}
          onVerifyOtp={async (phone, otp) => {
            const res = await apiRequest<{ accessToken: string; refreshToken?: string }>('/buyer/auth/verify', {
              method: 'POST',
              body: { phone, otp },
            });
            await authStorage.saveTokens(res.accessToken, res.refreshToken ?? null);
            setToken(res.accessToken);
            await loadAccountData(res.accessToken);
            await syncCartWithServer(localItems, couponCode, res.accessToken);
            const prof = await apiRequest<BuyerProfile>('/buyer/profile', { token: res.accessToken });
            setProfile(prof);
            if (prof.preferredLanguage) {
              setLang(localStore.setLanguage(prof.preferredLanguage));
            }
            return !prof.name;
          }}
          onSaveProfile={async (name, email) => {
            if (!token) return;
            const updated = await apiRequest<BuyerProfile>('/buyer/profile', {
              method: 'PATCH',
              token,
              body: { name, email: email || null },
            });
            setProfile(updated);
          }}
          onUseCurrentLocation={async () => {
            await detectGpsAndBoot();
            setLoginModalOpen(false);
          }}
          onManualLocation={() => {
            setLoginModalOpen(false);
            setLocationOpen(true);
          }}
          onBrowseGuest={() => setLoginModalOpen(false)}
          onClose={() => setLoginModalOpen(false)}
        />
      </Modal>

      <Toast
        message={toast?.msg ?? null}
        kind={toast?.kind ?? 'success'}
        bottomOffset={totalCartUnits > 0 ? 128 + insets.bottom : 74 + insets.bottom}
      />
    </View>
  );
}

export default function App() {
  useAutoOtaUpdate();
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <BuyerAppShell />
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const s = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  splashLogo: {
    width: 84,
    height: 84,
    borderRadius: 26,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  splashTitle: { fontSize: 30, fontWeight: '900', color: COLORS.text, letterSpacing: 0.6 },
  splashSub: { fontSize: 14, color: COLORS.textSecondary, marginTop: 4 },
  floatingCart: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: COLORS.success,
    borderRadius: RADIUS.lg,
    paddingHorizontal: 16,
    paddingVertical: 11,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 7,
  },
  cartCount: { color: '#FFFFFF', fontSize: 14, fontWeight: '900' },
  cartSub: { color: 'rgba(255,255,255,0.88)', fontSize: 11, fontWeight: '600' },
  cartCta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cartCtaTxt: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
});
