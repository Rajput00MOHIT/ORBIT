export type Lang = 'en' | 'hi';

export const COPY = {
  en: {
    tabs: {
      home: 'Home',
      products: 'Products',
      stock: 'Stock',
      orders: 'Orders',
      more: 'More',
    },
    addProduct: 'Add Product',
    receiveStock: 'Receive / ASN',
    logout: 'Logout',
    empty: 'No records found.',
    pendingSync: 'Refreshing live data...',
  },
  hi: {
    tabs: {
      home: 'होम',
      products: 'उत्पाद',
      stock: 'स्टॉक',
      orders: 'ऑर्डर',
      more: 'अधिक',
    },
    addProduct: 'उत्पाद जोड़ें',
    receiveStock: 'स्टॉक प्राप्त करें',
    logout: 'लॉग आउट',
    empty: 'कोई रिकॉर्ड नहीं मिला।',
    pendingSync: 'लाइव डेटा लोड हो रहा है...',
  },
} as const;
