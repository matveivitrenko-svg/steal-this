export interface Category {
  id: number;
  name: string;
  createdAt?: string;
  productCount: number;
}

export interface ProductImage {
  id: number;
  url: string;
  cardUrl: string;
  width: number;
  height: number;
  isMain: boolean;
  color: string | null;
}

export type StockStatus = 'in_stock' | 'on_order' | 'out_of_stock';
export type AuthenticityStatus = 'original' | 'replica' | '';

export interface Product {
  id: number;
  slug: string;
  name: string;
  brand: string;
  authenticity: AuthenticityStatus;
  price: number;
  description: string;
  material: string;
  categoryId: number;
  categoryName: string;
  inStock: boolean;
  stockStatus: StockStatus;
  isPopular: boolean;
  sizes: string[];
  colors: string[];
  createdAt: string;
  updatedAt: string;
  images: ProductImage[];
  mainImage: string;
  mainImageFull: string;
}

export interface ShippingConfig {
  freeFrom: number;
  cost: number;
}

export interface StorefrontResponse {
  products: Product[];
  categories: Category[];
  shipping: ShippingConfig;
}

export interface CartItem {
  key: string;
  productId: number;
  slug: string;
  name: string;
  price: number;
  image: string;
  imageId?: number | null;
  size: string | null;
  color: string | null;
  quantity: number;
}

export type DeliveryMethod = 'courier';
export type PaymentMethod = 'manager';
export type LegacyPaymentMethod = 'transfer' | 'card' | 'crypto' | 'instant' | 'cash';
export type OrderPaymentMethod = PaymentMethod | LegacyPaymentMethod;
export type OrderStatus = 'new' | 'confirmed' | 'shipped' | 'done' | 'cancelled';

export interface OrderItem {
  id: number;
  productId: number;
  productName: string;
  size: string | null;
  color: string | null;
  imageId: number | null;
  image: string;
  price: number;
  quantity: number;
}

export interface Order {
  id: number;
  number: string;
  customerName: string;
  phone: string;
  email: string;
  city: string;
  address: string;
  comment: string;
  deliveryMethod: DeliveryMethod;
  paymentMethod: OrderPaymentMethod;
  subtotal: number;
  discountAmount: number;
  promoCode: string;
  shipping: number;
  total: number;
  status: OrderStatus;
  createdAt: string;
  items: OrderItem[];
}

export interface OrderReceipt {
  id: number;
  number: string;
  paymentMethod: PaymentMethod;
  subtotal: number;
  discountAmount: number;
  promoCode: string;
  shipping: number;
  total: number;
  status: OrderStatus;
  createdAt: string;
}

export interface AuthUser {
  role: 'admin' | 'customer';
  username?: string;
  id?: number;
  email?: string;
  name?: string;
  emailVerified?: boolean;
  phone?: string;
}
