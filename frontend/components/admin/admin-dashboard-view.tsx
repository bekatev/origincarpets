'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useI18n } from '@/components/providers/i18n-provider';
import { useCurrency } from '@/components/providers/currency-provider';
import { useAuth } from '@/components/providers/auth-provider';
import { readStoredToken } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { API_ORIGIN, apiRequest, uploadImage } from '@/lib/api';
import type { Dictionary } from '@/lib/i18n';
import { FormattedPrice } from '@/components/products/formatted-price';
import { ProductPrice } from '@/components/products/product-price';

type AdminTab = 'overview' | 'orders' | 'customers' | 'categories' | 'products';

type Category = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
};

type ProductShipping = {
  weightKg: number | null;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
};

type Product = {
  id: string;
  slug: string;
  sku: string;
  title: string;
  description: string;
  price: number;
  compareAtPrice?: number | null;
  isActive: boolean;
  isPublished: boolean;
  isSold?: boolean;
  images: string[];
  origin?: string | null;
  category: { id: string; name: string; slug: string };
  attributes: { size: string | null; color: string | null; material: string | null; age?: string | null };
  shipping?: ProductShipping;
};

type ProductFormState = {
  title: string;
  slug: string;
  sku: string;
  description: string;
  price: string;
  compareAtPrice: string;
  onSale: boolean;
  categoryId: string;
  size: string;
  color: string;
  material: string;
  origin: string;
  age: string;
  weightKg: string;
  lengthCm: string;
  widthCm: string;
  heightCm: string;
  imagesText: string;
  isPublished: boolean;
  isSold: boolean;
};

const emptyProduct: ProductFormState = {
  title: '',
  slug: '',
  sku: '',
  description: '',
  price: '',
  compareAtPrice: '',
  onSale: false,
  categoryId: '',
  size: '',
  color: '',
  material: '',
  origin: '',
  age: '',
  weightKg: '',
  lengthCm: '',
  widthCm: '',
  heightCm: '',
  imagesText: '',
  isPublished: true,
  isSold: false
};

type AdminOrder = {
  id: string;
  orderNumber: string;
  status: 'PENDING' | 'PAID' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED' | 'CONFIRMED' | 'FULFILLED' | 'REFUNDED';
  currency: string;
  subtotal: number;
  shippingCost: number;
  merchantShippingCostGel: number | null;
  total: number;
  deliveryMethod: string | null;
  shippingProvider: string | null;
  billableWeightKg: number | null;
  packageLengthCm: number | null;
  packageWidthCm: number | null;
  packageHeightCm: number | null;
  parcelTrackingNumber: string | null;
  shipmentNotifiedAt: string | null;
  createdAt: string;
  customer: { id: string | null; email: string | null; name: string | null; isGuest?: boolean };
  itemsCount: number;
};

type Customer = {
  id: string;
  email: string;
  fullName: string | null;
  createdAt: string;
  ordersCount: number;
  spentTotal: number;
};

type AdminOverview = { orders: number; revenue: number; products: number; customers: number };

function resolveAdminImageSrc(url: string) {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  const path = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  if (path.startsWith('/uploads/')) {
    const name = path.slice('/uploads/'.length);
    return `${API_ORIGIN}/api/media/file/${name.replace(/\./g, '~')}`;
  }
  if (/^\/api\/media\/[^/]+\.(png|jpe?g|webp|gif)$/i.test(path)) {
    const name = path.slice('/api/media/'.length);
    return `${API_ORIGIN}/api/media/file/${name.replace(/\./g, '~')}`;
  }
  if (path.startsWith('/api/')) {
    return `${API_ORIGIN}${path}`;
  }
  return `${API_ORIGIN}${path}`;
}

function parseOptionalNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const emptyShipping: ProductShipping = {
  weightKg: null,
  lengthCm: null,
  widthCm: null,
  heightCm: null
};

function normalizeProduct(product: Product): Product {
  const isPublished = product.isPublished ?? product.isActive;
  return {
    ...product,
    isPublished,
    isActive: isPublished,
    shipping: product.shipping ?? emptyShipping
  };
}

function hasShippingData(shipping?: ProductShipping) {
  return Boolean(
    shipping?.weightKg != null &&
      shipping?.lengthCm != null &&
      shipping?.widthCm != null &&
      shipping?.heightCm != null
  );
}

function hasFormShippingData(form: Pick<ProductFormState, 'weightKg' | 'lengthCm' | 'widthCm' | 'heightCm'>) {
  return (
    parseOptionalNumber(form.weightKg) != null &&
    parseOptionalNumber(form.lengthCm) != null &&
    parseOptionalNumber(form.widthCm) != null &&
    parseOptionalNumber(form.heightCm) != null
  );
}

function applyShippingField(
  setProductForm: Dispatch<SetStateAction<ProductFormState>>,
  field: 'weightKg' | 'lengthCm' | 'widthCm' | 'heightCm',
  value: string
) {
  setProductForm((prev) => {
    const next = { ...prev, [field]: value };
    if (!hasFormShippingData(next)) {
      next.isPublished = false;
    }
    return next;
  });
}

function isFormFieldMissing(value: string) {
  return !value.trim();
}

function missingShippingInputClass(isEditing: boolean, value: string) {
  return cn(
    'oc-input',
    isEditing &&
      isFormFieldMissing(value) &&
      'border-red-600 bg-red-50/40 text-red-800 placeholder:text-red-400 dark:border-red-500 dark:bg-red-950/20 dark:text-red-300'
  );
}

const ORDER_STATUS_OPTIONS = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED'] as const;

export function AdminDashboardView() {
  const { dict } = useI18n();
  const a = dict.admin;
  const { user } = useAuth();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [productsTotal, setProductsTotal] = useState(0);
  const [categoryForm, setCategoryForm] = useState({ name: '', slug: '', description: '' });
  const [productForm, setProductForm] = useState<ProductFormState>(emptyProduct);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const uploadingRef = useRef(false);

  const token = readStoredToken();
  const isAdmin = user?.role === 'ADMIN';

  async function loadAll(authToken: string) {
    const [overviewData, ordersData, customersData, categoryData, productData] = await Promise.all([
      apiRequest<AdminOverview>('/admin/overview', authToken),
      apiRequest<AdminOrder[]>('/admin/orders', authToken),
      apiRequest<Customer[]>('/admin/customers', authToken),
      apiRequest<Category[]>('/products/admin/categories/all', authToken),
      apiRequest<{ items: Product[]; meta: { total: number } }>('/products/admin/all?limit=500', authToken)
    ]);

    setOverview(overviewData);
    setOrders(ordersData);
    setCustomers(customersData);
    setCategories(categoryData);
    setProducts(productData.items.map(normalizeProduct));
    setProductsTotal(productData.meta?.total ?? productData.items.length);

    // Only fill empty category on create form — never touch an in-progress edit.
    setProductForm((prev) => {
      if (prev.categoryId || !categoryData.length) return prev;
      return { ...prev, categoryId: categoryData[0].id };
    });
  }

  useEffect(() => {
    if (!token || !isAdmin) return;
    setLoading(true);
    void loadAll(token)
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : a.loadFailed))
      .finally(() => setLoading(false));
  }, [token, isAdmin, a.loadFailed]);

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'overview', label: a.tabs.overview },
    { id: 'orders', label: a.tabs.orders },
    { id: 'customers', label: a.tabs.customers },
    { id: 'categories', label: a.tabs.categories },
    { id: 'products', label: a.tabs.products }
  ];

  function flash(msg: string) {
    setMessage(msg);
    setError(null);
  }

  function flashError(msg: string) {
    setError(msg);
    setMessage(null);
  }

  async function revalidateShop(authToken: string) {
    try {
      await fetch('/revalidate-shop', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` }
      });
    } catch {
      // Shop cache refresh is best-effort; admin save already succeeded.
    }
  }

  function productToFormState(product: Product): ProductFormState {
    const onSale = product.compareAtPrice != null && Number(product.compareAtPrice) > 0;
    return {
      title: product.title,
      slug: product.slug,
      sku: product.sku,
      description: product.description,
      price: product.price.toString(),
      compareAtPrice: onSale && product.compareAtPrice != null ? product.compareAtPrice.toString() : '',
      onSale,
      categoryId: product.category.id,
      size: product.attributes.size ?? '',
      color: product.attributes.color ?? '',
      material: product.attributes.material ?? '',
      origin: product.origin ?? '',
      age: product.attributes.age ?? '',
      weightKg: product.shipping?.weightKg?.toString() ?? '',
      lengthCm: product.shipping?.lengthCm?.toString() ?? '',
      widthCm: product.shipping?.widthCm?.toString() ?? '',
      heightCm: product.shipping?.heightCm?.toString() ?? '',
      imagesText: product.images.join('\n'),
      isPublished: product.isPublished,
      isSold: Boolean(product.isSold)
    };
  }

  function applySavedProductToForm(product: Product) {
    const next = normalizeProduct(product);
    setEditingProductId(next.id);
    setProductForm(productToFormState(next));
    setProducts((prev) => {
      const exists = prev.some((p) => p.id === next.id);
      return exists ? prev.map((p) => (p.id === next.id ? next : p)) : [next, ...prev];
    });
    return next;
  }

  async function onCreateCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setBusy(true);
    try {
      await apiRequest('/products/categories', token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(categoryForm)
      });
      setCategoryForm({ name: '', slug: '', description: '' });
      await loadAll(token);
      flash(a.categories.created);
    } catch (actionError) {
      flashError(actionError instanceof Error ? actionError.message : a.categories.createFailed);
    } finally {
      setBusy(false);
    }
  }

  async function onSubmitProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;
    const authToken = readStoredToken();
    if (!authToken) {
      flashError('Session expired — please log in again');
      return;
    }

    savingRef.current = true;
    setBusy(true);
    const wasEditing = Boolean(editingProductId);
    const editingId = editingProductId;
    try {
      const images = [
        ...new Set(
          productForm.imagesText
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
        )
      ];
      const salePrice = Number(productForm.price);
      const compareAtPrice = productForm.onSale ? Number(productForm.compareAtPrice) : null;

      if (!productForm.title.trim() || !productForm.slug.trim() || !productForm.sku.trim()) {
        throw new Error('Title, slug, and SKU are required');
      }
      if (!Number.isFinite(salePrice) || salePrice < 0) {
        throw new Error('Price must be a valid number');
      }
      if (productForm.onSale) {
        if (!Number.isFinite(compareAtPrice) || compareAtPrice == null || compareAtPrice < 0) {
          throw new Error(a.products.onSaleRequiresPrices);
        }
        if (!(compareAtPrice > salePrice)) {
          throw new Error(a.products.onSaleInvalidPrices);
        }
      }
      if (!productForm.categoryId) {
        throw new Error('Category is required');
      }

      const payload: {
        title: string;
        slug: string;
        sku: string;
        description: string;
        price: number;
        compareAtPrice?: number | null;
        categoryId: string;
        size?: string;
        color?: string;
        material?: string;
        origin: string;
        age: string;
        weightKg?: number;
        lengthCm?: number;
        widthCm?: number;
        heightCm?: number;
        images: string[];
        isPublished: boolean;
        isSold: boolean;
      } = {
        title: productForm.title.trim(),
        slug: productForm.slug.trim(),
        sku: productForm.sku.trim(),
        description: productForm.description.trim() || productForm.title.trim(),
        price: salePrice,
        categoryId: productForm.categoryId,
        size: productForm.size.trim() || undefined,
        color: productForm.color.trim() || undefined,
        material: productForm.material.trim() || undefined,
        origin: productForm.origin.trim(),
        age: productForm.age.trim(),
        weightKg: parseOptionalNumber(productForm.weightKg),
        lengthCm: parseOptionalNumber(productForm.lengthCm),
        widthCm: parseOptionalNumber(productForm.widthCm),
        heightCm: parseOptionalNumber(productForm.heightCm),
        images,
        isPublished: productForm.isPublished,
        isSold: productForm.isSold
      };

      // Updates must clear compare-at when sale is unchecked; creates only send it when on sale.
      if (editingId) {
        payload.compareAtPrice = compareAtPrice;
      } else if (compareAtPrice != null) {
        payload.compareAtPrice = compareAtPrice;
      }

      const saved = await apiRequest<Product>(
        editingId ? `/products/admin/${editingId}` : '/products',
        authToken,
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }
      );

      const next = applySavedProductToForm(saved);
      setTab('products');

      if (wasEditing) {
        flash(`${a.products.updated} · ${next.images.length} image(s) saved`);
      } else if (next.isPublished) {
        flash(`${a.products.createdPublished} · ${next.images.length} image(s)`);
      } else {
        flash(a.products.createdUnpublished);
      }

      try {
        await loadAll(authToken);
      } catch {
        // Save already succeeded — don't surface a reload failure as a failed save.
      }
      await revalidateShop(authToken);
    } catch (actionError) {
      flashError(actionError instanceof Error ? actionError.message : a.products.saveFailed);
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }

  async function onDeleteProduct(id: string) {
    if (!token || !window.confirm(a.products.deleteConfirm)) return;
    setBusy(true);
    try {
      await apiRequest(`/products/${id}`, token, { method: 'DELETE' });
      await loadAll(token);
      flash(a.products.deleted);
    } catch (actionError) {
      flashError(actionError instanceof Error ? actionError.message : a.products.deleteFailed);
    } finally {
      setBusy(false);
    }
  }

  async function onTogglePublished(product: Product) {
    const authToken = readStoredToken();
    if (!authToken) {
      flashError('Session expired — please log in again');
      return;
    }
    if (!product.isPublished && !hasShippingData(product.shipping)) {
      flashError(a.products.publishRequiresShipping);
      return;
    }
    setBusy(true);
    try {
      await apiRequest(`/products/admin/${product.id}`, authToken, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPublished: !product.isPublished })
      });
      await loadAll(authToken);
      if (editingProductId === product.id) {
        setProductForm((prev) => ({ ...prev, isPublished: !product.isPublished }));
      }
      await revalidateShop(authToken);
      flash(a.products.updated);
    } catch (actionError) {
      flashError(actionError instanceof Error ? actionError.message : a.products.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function onDeleteCategory(id: string) {
    if (!token || !window.confirm(a.categories.deleteConfirm)) return;
    setBusy(true);
    try {
      await apiRequest(`/products/categories/${id}`, token, { method: 'DELETE' });
      await loadAll(token);
      flash(a.categories.deleted);
    } catch (actionError) {
      flashError(actionError instanceof Error ? actionError.message : a.categories.deleteFailed);
    } finally {
      setBusy(false);
    }
  }

  async function onUploadImage(file: File | null) {
    if (!file) {
      flashError(a.products.uploadFailed);
      return;
    }
    if (uploadingRef.current || savingRef.current) {
      flashError('Please wait for the current save/upload to finish');
      return;
    }
    const authToken = readStoredToken();
    if (!authToken) {
      flashError('Session expired — please log in again');
      return;
    }

    const lower = file.name.toLowerCase();
    const typeOk =
      file.type === 'image/jpeg' ||
      file.type === 'image/png' ||
      file.type === 'image/webp' ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.png') ||
      lower.endsWith('.webp');
    if (!typeOk) {
      flashError('Only jpg/jpeg/png/webp files are allowed (not HEIC)');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      flashError('Image is too large (max 12MB)');
      return;
    }

    uploadingRef.current = true;
    setBusy(true);
    try {
      const uploaded = await uploadImage(file, authToken);
      const path = uploaded.url.startsWith('/') ? uploaded.url : `/${uploaded.url}`;
      setProductForm((prev) => ({
        ...prev,
        imagesText: prev.imagesText ? `${prev.imagesText}\n${path}` : path
      }));
      flash(`${a.products.uploadSuccess}: ${path}`);
    } catch (uploadError) {
      flashError(uploadError instanceof Error ? uploadError.message : a.products.uploadFailed);
    } finally {
      uploadingRef.current = false;
      setBusy(false);
    }
  }

  async function onChangeOrderStatus(orderId: string, status: (typeof ORDER_STATUS_OPTIONS)[number]) {
    if (!token) return;
    setBusy(true);
    try {
      await apiRequest(`/admin/orders/${orderId}/status`, token, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      await loadAll(token);
      flash(a.orders.statusUpdated.replace('{status}', a.orders.status[status]));
    } catch (actionError) {
      flashError(actionError instanceof Error ? actionError.message : a.orders.updateFailed);
    } finally {
      setBusy(false);
    }
  }

  async function onSaveOrderTracking(orderId: string, trackingNumber: string) {
    if (!token) return;
    setBusy(true);
    try {
      await apiRequest(`/admin/orders/${orderId}/tracking`, token, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackingNumber })
      });
      await loadAll(token);
      flash(a.orders.trackingSaved);
    } catch (actionError) {
      flashError(actionError instanceof Error ? actionError.message : a.orders.trackingFailed);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(product: Product) {
    setEditingProductId(product.id);
    setProductForm(productToFormState(product));
    setTab('products');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (!token || !isAdmin) return null;

  return (
    <main className="oc-section-tight pb-24">
      <div className="oc-container max-w-6xl">
        <header className="flex flex-wrap items-end justify-between gap-6 border-b border-[var(--oc-line)] pb-8">
          <div>
            <p className="oc-eyebrow">{a.title}</p>
            <h1 className="oc-heading-sm mt-2">{a.title}</h1>
            <p className="oc-body mt-3 max-w-xl">{a.subtitle}</p>
          </div>
          <Link href="/products" className="oc-btn-ghost">
            ← {a.backToShop}
          </Link>
        </header>

        <nav className="mt-8 flex flex-wrap gap-2 border-b border-[var(--oc-line)] pb-px">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                'px-4 py-3 text-[10px] font-medium uppercase tracking-[0.22em] transition',
                tab === item.id
                  ? 'border-b border-[var(--oc-ink)] text-[var(--oc-ink)]'
                  : 'text-[var(--oc-muted)] hover:text-[var(--oc-ink)]'
              )}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <AnimatePresence mode="wait">
          {(error || message) && (
            <motion.div
              key={error ? 'err' : 'ok'}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className={cn(
                'mt-6 border px-4 py-3 text-sm',
                error
                  ? 'border-red-500/30 bg-red-500/10 text-red-800 dark:text-red-200'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
              )}
            >
              {error ?? message}
            </motion.div>
          )}
        </AnimatePresence>

        {loading ? (
          <p className="oc-body mt-12">{a.loading}</p>
        ) : (
          <div className="mt-10">
            {tab === 'overview' && <OverviewTab a={a} overview={overview} />}
            {tab === 'orders' && (
              <OrdersTab
                a={a}
                orders={orders}
                busy={busy}
                onStatusChange={onChangeOrderStatus}
                onSaveTracking={onSaveOrderTracking}
              />
            )}
            {tab === 'customers' && <CustomersTab a={a} customers={customers} />}
            {tab === 'categories' && (
              <CategoriesTab
                a={a}
                categories={categories}
                categoryForm={categoryForm}
                setCategoryForm={setCategoryForm}
                busy={busy}
                onSubmit={onCreateCategory}
                onDelete={onDeleteCategory}
              />
            )}
            {tab === 'products' && (
              <ProductsTab
                a={a}
                products={products}
                productsTotal={productsTotal}
                categories={categories}
                productForm={productForm}
                setProductForm={setProductForm}
                editingProductId={editingProductId}
                busy={busy}
                onSubmit={onSubmitProduct}
                onUpload={onUploadImage}
                onEdit={startEdit}
                onDelete={onDeleteProduct}
                onTogglePublished={onTogglePublished}
                onCancelEdit={() => {
                  setEditingProductId(null);
                  setProductForm({ ...emptyProduct, categoryId: categories[0]?.id ?? '' });
                }}
              />
            )}
          </div>
        )}
      </div>
    </main>
  );
}

type AdminDict = Dictionary['admin'];

function OverviewTab({ a, overview }: { a: AdminDict; overview: AdminOverview | null }) {
  const { formatPrice } = useCurrency();

  return (
    <div className="space-y-8">
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label={a.metrics.orders} value={overview?.orders ?? 0} />
        <MetricCard label={a.metrics.revenue} value={formatPrice(overview?.revenue ?? 0)} />
        <MetricCard label={a.metrics.products} value={overview?.products ?? 0} />
        <MetricCard label={a.metrics.customers} value={overview?.customers ?? 0} />
      </section>
    </div>
  );
}

function OrdersTab({
  a,
  orders,
  busy,
  onStatusChange,
  onSaveTracking
}: {
  a: AdminDict;
  orders: AdminOrder[];
  busy: boolean;
  onStatusChange: (id: string, status: (typeof ORDER_STATUS_OPTIONS)[number]) => void;
  onSaveTracking: (id: string, trackingNumber: string) => void;
}) {
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});
  const { formatPrice } = useCurrency();

  if (!orders.length) {
    return <EmptyState text={a.orders.empty} />;
  }

  return (
    <section className="space-y-3">
      <h2 className="oc-eyebrow">{a.orders.title}</h2>
      {orders.map((order) => (
        <article key={order.id} className="oc-surface p-4 sm:p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-display text-lg uppercase tracking-[0.08em]">{order.orderNumber}</p>
              <p className="mt-1 text-sm text-[var(--oc-muted)]">
                {order.customer.name || order.customer.email || 'Guest'}
                {order.customer.isGuest ? ' · Guest' : ''}
              </p>
              <p className="text-xs text-[var(--oc-muted)]">
                {new Date(order.createdAt).toLocaleString()} ·{' '}
                {a.orders.items.replace('{count}', String(order.itemsCount))}
                {order.deliveryMethod ? ` · ${order.deliveryMethod}` : ''}
              </p>
              <dl className="mt-3 grid gap-1 text-xs text-[var(--oc-muted)] sm:grid-cols-2">
                <div>
                  <dt className="uppercase tracking-[0.12em]">{a.orders.customerShipping}</dt>
                  <dd className="mt-0.5 text-[var(--oc-ink)]">
                    {order.shippingCost === 0
                      ? a.orders.customerShippingFree
                      : formatPrice(order.shippingCost)}
                  </dd>
                </div>
                <div>
                  <dt className="uppercase tracking-[0.12em]">{a.orders.merchantShippingCost}</dt>
                  <dd className="mt-0.5 font-medium text-[var(--oc-ink)]">
                    {order.merchantShippingCostGel != null
                      ? `₾${order.merchantShippingCostGel.toFixed(2)}`
                      : a.orders.merchantShippingCostUnavailable}
                  </dd>
                </div>
                {order.billableWeightKg != null && order.packageLengthCm != null && (
                  <div className="sm:col-span-2">
                    <dt className="uppercase tracking-[0.12em]">{a.orders.packageDetails}</dt>
                    <dd className="mt-0.5 text-[var(--oc-ink)]">
                      {a.orders.packageWeight.replace('{weight}', String(order.billableWeightKg))}
                      {order.packageWidthCm != null && order.packageHeightCm != null
                        ? ` · ${a.orders.packageDimensions
                            .replace('{length}', String(order.packageLengthCm))
                            .replace('{width}', String(order.packageWidthCm))
                            .replace('{height}', String(order.packageHeightCm))}`
                        : ''}
                    </dd>
                  </div>
                )}
                {order.parcelTrackingNumber && (
                  <div className="sm:col-span-2">
                    <dt className="uppercase tracking-[0.12em]">{a.orders.tracking}</dt>
                    <dd className="mt-0.5 font-mono text-[var(--oc-ink)]">{order.parcelTrackingNumber}</dd>
                  </div>
                )}
                {order.status === 'PAID' && !order.shipmentNotifiedAt && (
                  <div className="sm:col-span-2 text-amber-700">{a.orders.shipmentPending}</div>
                )}
              </dl>
              <form
                className="mt-3 flex flex-col gap-2 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  const draft = trackingDrafts[order.id]?.trim();
                  if (draft) onSaveTracking(order.id, draft);
                }}
              >
                <input
                  className="oc-input flex-1 py-2 text-sm"
                  placeholder={a.orders.trackingPlaceholder}
                  value={trackingDrafts[order.id] ?? order.parcelTrackingNumber ?? ''}
                  onChange={(event) =>
                    setTrackingDrafts((prev) => ({ ...prev, [order.id]: event.target.value }))
                  }
                  disabled={busy}
                />
                <button type="submit" className="oc-btn-primary py-2 text-xs" disabled={busy}>
                  {a.orders.trackingSave}
                </button>
              </form>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold uppercase tracking-[0.08em]">
                {formatPrice(order.total)}
              </span>
              <select
                className="oc-input min-w-[10rem] py-2 text-sm"
                value={order.status}
                onChange={(e) => onStatusChange(order.id, e.target.value as (typeof ORDER_STATUS_OPTIONS)[number])}
                disabled={busy}
              >
                {ORDER_STATUS_OPTIONS.map((status) => (
                  <option key={status} value={status}>
                    {a.orders.status[status]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </article>
      ))}
    </section>
  );
}

function CustomersTab({ a, customers }: { a: AdminDict; customers: Customer[] }) {
  if (!customers.length) return <EmptyState text={a.customers.empty} />;

  return (
    <section>
      <h2 className="oc-eyebrow mb-6">{a.customers.title}</h2>
      <div className="oc-surface overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[var(--oc-line)] bg-[var(--oc-bg-secondary)]">
            <tr>
              <th className="px-4 py-3 font-medium uppercase tracking-[0.14em] text-[var(--oc-muted)]">Email</th>
              <th className="hidden px-4 py-3 font-medium uppercase tracking-[0.14em] text-[var(--oc-muted)] sm:table-cell">Name</th>
              <th className="px-4 py-3 font-medium uppercase tracking-[0.14em] text-[var(--oc-muted)]">{a.customers.orders}</th>
              <th className="px-4 py-3 font-medium uppercase tracking-[0.14em] text-[var(--oc-muted)]">{a.customers.spent}</th>
            </tr>
          </thead>
          <tbody>
            {customers.map((customer) => (
              <tr key={customer.id} className="border-b border-[var(--oc-line)] last:border-0">
                <td className="px-4 py-3">{customer.email}</td>
                <td className="hidden px-4 py-3 text-[var(--oc-muted)] sm:table-cell">
                  {customer.fullName || a.customers.unnamed}
                </td>
                <td className="px-4 py-3">{customer.ordersCount}</td>
                <td className="px-4 py-3">
                  <FormattedPrice amount={customer.spentTotal} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function CategoriesTab({
  a,
  categories,
  categoryForm,
  setCategoryForm,
  busy,
  onSubmit,
  onDelete
}: {
  a: AdminDict;
  categories: Category[];
  categoryForm: { name: string; slug: string; description: string };
  setCategoryForm: Dispatch<SetStateAction<{ name: string; slug: string; description: string }>>;
  busy: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_1.2fr]">
      <section className="oc-surface p-6">
        <h2 className="font-display text-xl uppercase tracking-[0.1em]">{a.categories.create}</h2>
        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <Field label={a.categories.name}>
            <input
              className="oc-input"
              value={categoryForm.name}
              onChange={(e) => setCategoryForm((p) => ({ ...p, name: e.target.value }))}
              required
            />
          </Field>
          <Field label={a.categories.slug}>
            <input
              className="oc-input"
              value={categoryForm.slug}
              onChange={(e) => setCategoryForm((p) => ({ ...p, slug: e.target.value }))}
              required
            />
          </Field>
          <Field label={a.categories.description}>
            <input
              className="oc-input"
              value={categoryForm.description}
              onChange={(e) => setCategoryForm((p) => ({ ...p, description: e.target.value }))}
            />
          </Field>
          <button className="oc-btn-primary w-full sm:w-auto" disabled={busy} type="submit">
            {a.categories.add}
          </button>
        </form>
      </section>

      <section>
        <h2 className="oc-eyebrow mb-4">{a.categories.title}</h2>
        {!categories.length ? (
          <EmptyState text={a.categories.empty} />
        ) : (
          <ul className="space-y-2">
            {categories.map((category) => (
              <li
                key={category.id}
                className="oc-surface flex items-center justify-between gap-4 px-4 py-3 text-sm"
              >
                <span>
                  <span className="font-medium text-[var(--oc-ink)]">{category.name}</span>
                  <span className="ml-2 text-[var(--oc-muted)]">/{category.slug}</span>
                </span>
                <button
                  type="button"
                  className="text-xs uppercase tracking-[0.14em] text-red-600 hover:underline dark:text-red-400"
                  onClick={() => onDelete(category.id)}
                >
                  {a.categories.delete}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ProductsTab({
  a,
  products,
  productsTotal,
  categories,
  productForm,
  setProductForm,
  editingProductId,
  busy,
  onSubmit,
  onUpload,
  onEdit,
  onDelete,
  onTogglePublished,
  onCancelEdit
}: {
  a: AdminDict;
  products: Product[];
  productsTotal: number;
  categories: Category[];
  productForm: ProductFormState;
  setProductForm: Dispatch<SetStateAction<ProductFormState>>;
  editingProductId: string | null;
  busy: boolean;
  onSubmit: (e: FormEvent<HTMLFormElement>) => void;
  onUpload: (file: File | null) => void;
  onEdit: (product: Product) => void;
  onDelete: (id: string) => void;
  onTogglePublished: (product: Product) => void;
  onCancelEdit: () => void;
}) {
  const [showMissingShippingOnly, setShowMissingShippingOnly] = useState(false);
  const [showUnpublishedOnly, setShowUnpublishedOnly] = useState(false);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [search, setSearch] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [filterSize, setFilterSize] = useState('');
  const [filterMaterial, setFilterMaterial] = useState('');
  const [filterColor, setFilterColor] = useState('');
  const [filterOrigin, setFilterOrigin] = useState('');

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('oc-admin-products-view');
      if (stored === 'list' || stored === 'grid') setView(stored);
    } catch {
      /* ignore */
    }
  }, []);

  const setViewMode = (next: 'grid' | 'list') => {
    setView(next);
    try {
      window.localStorage.setItem('oc-admin-products-view', next);
    } catch {
      /* ignore */
    }
  };

  const parsedImages = useMemo(
    () =>
      productForm.imagesText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    [productForm.imagesText]
  );

  const facetOptions = useMemo(() => {
    const collect = (values: Array<string | null | undefined>) =>
      [...new Set(values.map((v) => v?.trim()).filter((v): v is string => Boolean(v)))].sort((a2, b2) =>
        a2.localeCompare(b2)
      );
    return {
      sizes: collect(products.map((p) => p.attributes.size)),
      materials: collect(products.map((p) => p.attributes.material)),
      colors: collect(products.map((p) => p.attributes.color)),
      origins: collect(products.map((p) => p.origin))
    };
  }, [products]);

  const hasActiveFilters = Boolean(
    search.trim() || filterCategory || filterSize || filterMaterial || filterColor || filterOrigin
  );

  const clearFilters = () => {
    setSearch('');
    setFilterCategory('');
    setFilterSize('');
    setFilterMaterial('');
    setFilterColor('');
    setFilterOrigin('');
  };

  const visibleProducts = useMemo(() => {
    let list = products;
    if (showMissingShippingOnly) {
      list = list.filter((product) => !hasShippingData(product.shipping));
    }
    if (showUnpublishedOnly) {
      list = list.filter((product) => !product.isPublished);
    }
    const query = search.trim().toLowerCase();
    if (query) {
      list = list.filter((product) =>
        [product.title, product.sku, product.slug, product.description]
          .filter(Boolean)
          .some((value) => value.toLowerCase().includes(query))
      );
    }
    if (filterCategory) {
      list = list.filter((product) => product.category.id === filterCategory);
    }
    if (filterSize) {
      list = list.filter((product) => product.attributes.size === filterSize);
    }
    if (filterMaterial) {
      list = list.filter((product) => product.attributes.material === filterMaterial);
    }
    if (filterColor) {
      list = list.filter((product) => product.attributes.color === filterColor);
    }
    if (filterOrigin) {
      list = list.filter((product) => product.origin === filterOrigin);
    }
    return list;
  }, [
    products,
    showMissingShippingOnly,
    showUnpublishedOnly,
    search,
    filterCategory,
    filterSize,
    filterMaterial,
    filterColor,
    filterOrigin
  ]);

  const missingShippingCount = useMemo(
    () => products.filter((product) => !hasShippingData(product.shipping)).length,
    [products]
  );

  const storefrontVisibleCount = useMemo(
    () => products.filter((product) => product.isPublished && hasShippingData(product.shipping)).length,
    [products]
  );

  const unpublishedCount = useMemo(
    () => products.filter((product) => !product.isPublished).length,
    [products]
  );

  return (
    <div className="space-y-12">
      <section className="oc-surface p-6 sm:p-8">
        <h2 className="font-display text-xl uppercase tracking-[0.1em]">
          {editingProductId ? a.products.edit : a.products.create}
        </h2>
        <form onSubmit={onSubmit} className="mt-6 space-y-5">
          <div className="grid gap-4 md:grid-cols-3">
            <Field label={a.products.titleLabel}>
              <input className="oc-input" value={productForm.title} onChange={(e) => setProductForm((p) => ({ ...p, title: e.target.value }))} required />
            </Field>
            <Field label={a.products.slug}>
              <input className="oc-input" value={productForm.slug} onChange={(e) => setProductForm((p) => ({ ...p, slug: e.target.value }))} required />
            </Field>
            <Field label={a.products.sku}>
              <input className="oc-input" value={productForm.sku} onChange={(e) => setProductForm((p) => ({ ...p, sku: e.target.value }))} required />
            </Field>
          </div>
          <Field label={a.products.description}>
            <textarea className="oc-input min-h-28" value={productForm.description} onChange={(e) => setProductForm((p) => ({ ...p, description: e.target.value }))} required />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-3 border border-[var(--oc-line)] px-4 py-3 text-sm">
              <input
                type="checkbox"
                checked={productForm.onSale}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setProductForm((p) =>
                    checked
                      ? { ...p, onSale: true }
                      : { ...p, onSale: false, compareAtPrice: '' }
                  );
                }}
                className="h-4 w-4 accent-[var(--oc-ink)]"
              />
              <span>
                <span className="font-medium text-[var(--oc-ink)]">{a.products.onSale}</span>
                <span className="mt-0.5 block text-xs text-[var(--oc-muted)]">{a.products.onSaleHint}</span>
              </span>
            </label>
          </div>
          {productForm.onSale ? (
            <div className="grid gap-4 md:grid-cols-2">
              <Field label={a.products.compareAtPrice}>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="oc-input"
                  value={productForm.compareAtPrice}
                  onChange={(e) => setProductForm((p) => ({ ...p, compareAtPrice: e.target.value }))}
                  required
                />
              </Field>
              <Field label={a.products.salePrice}>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="oc-input"
                  value={productForm.price}
                  onChange={(e) => setProductForm((p) => ({ ...p, price: e.target.value }))}
                  required
                />
              </Field>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Field label={a.products.price}>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="oc-input"
                  value={productForm.price}
                  onChange={(e) => setProductForm((p) => ({ ...p, price: e.target.value }))}
                  required
                />
              </Field>
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Field label={a.products.category}>
              <select className="oc-input" value={productForm.categoryId} onChange={(e) => setProductForm((p) => ({ ...p, categoryId: e.target.value }))} required>
                <option value="">{a.products.selectCategory}</option>
                {categories
                  .filter((c) => c.slug !== 'sale' && c.slug !== 'antique')
                  .map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
            <Field label={a.products.size}>
              <input className="oc-input" value={productForm.size} onChange={(e) => setProductForm((p) => ({ ...p, size: e.target.value }))} />
            </Field>
            <Field label={a.products.color}>
              <input className="oc-input" value={productForm.color} onChange={(e) => setProductForm((p) => ({ ...p, color: e.target.value }))} />
            </Field>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Field label={a.products.material}>
              <input className="oc-input" value={productForm.material} onChange={(e) => setProductForm((p) => ({ ...p, material: e.target.value }))} />
            </Field>
            <Field label={a.products.origin}>
              <input className="oc-input" value={productForm.origin} onChange={(e) => setProductForm((p) => ({ ...p, origin: e.target.value }))} />
            </Field>
            <Field label={a.products.age}>
              <input className="oc-input" value={productForm.age} onChange={(e) => setProductForm((p) => ({ ...p, age: e.target.value }))} placeholder="e.g. Antic handmade" />
            </Field>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex cursor-pointer items-center gap-3 border border-[var(--oc-line)] px-4 py-3 text-sm">
              <input
                type="checkbox"
                checked={productForm.isSold}
                onChange={(e) => setProductForm((p) => ({ ...p, isSold: e.target.checked }))}
                className="h-4 w-4 accent-[var(--oc-ink)]"
              />
              <span>
                <span className="font-medium text-[var(--oc-ink)]">{a.products.isSold}</span>
                <span className="mt-0.5 block text-xs text-[var(--oc-muted)]">{a.products.isSoldHint}</span>
              </span>
            </label>
            <label
              className={cn(
                'flex items-center gap-3 border border-[var(--oc-line)] px-4 py-3 text-sm',
                hasFormShippingData(productForm) ? 'cursor-pointer' : 'cursor-not-allowed opacity-70'
              )}
            >
              <input
                type="checkbox"
                checked={hasFormShippingData(productForm) && productForm.isPublished}
                disabled={!hasFormShippingData(productForm)}
                onChange={(e) => setProductForm((p) => ({ ...p, isPublished: e.target.checked }))}
                className="h-4 w-4 accent-[var(--oc-ink)] disabled:cursor-not-allowed"
              />
              <span>
                <span className="font-medium text-[var(--oc-ink)]">{a.products.isPublished}</span>
                <span className="mt-0.5 block text-xs text-[var(--oc-muted)]">
                  {hasFormShippingData(productForm)
                    ? a.products.isPublishedHint
                    : a.products.isPublishedBlockedHint}
                </span>
              </span>
            </label>
          </div>
          <div className="space-y-3 border border-[var(--oc-line)] p-4">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-[var(--oc-muted)]">
                {a.products.shippingSection}
              </p>
              <p className="mt-1 text-xs text-[var(--oc-muted)]">{a.products.shippingHint}</p>
            </div>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Field
                label={a.products.weightKg}
                highlightMissing={isFormFieldMissing(productForm.weightKg)}
              >
                <input
                  type="number"
                  min={0.1}
                  step="0.1"
                  className={missingShippingInputClass(true, productForm.weightKg)}
                  value={productForm.weightKg}
                  onChange={(e) => applyShippingField(setProductForm, 'weightKg', e.target.value)}
                />
              </Field>
              <Field
                label={a.products.lengthCm}
                highlightMissing={isFormFieldMissing(productForm.lengthCm)}
              >
                <input
                  type="number"
                  min={10}
                  step="1"
                  className={missingShippingInputClass(true, productForm.lengthCm)}
                  value={productForm.lengthCm}
                  onChange={(e) => applyShippingField(setProductForm, 'lengthCm', e.target.value)}
                />
              </Field>
              <Field
                label={a.products.widthCm}
                highlightMissing={isFormFieldMissing(productForm.widthCm)}
              >
                <input
                  type="number"
                  min={10}
                  step="1"
                  className={missingShippingInputClass(true, productForm.widthCm)}
                  value={productForm.widthCm}
                  onChange={(e) => applyShippingField(setProductForm, 'widthCm', e.target.value)}
                />
              </Field>
              <Field
                label={a.products.heightCm}
                highlightMissing={isFormFieldMissing(productForm.heightCm)}
              >
                <input
                  type="number"
                  min={5}
                  step="1"
                  className={missingShippingInputClass(true, productForm.heightCm)}
                  value={productForm.heightCm}
                  onChange={(e) => applyShippingField(setProductForm, 'heightCm', e.target.value)}
                />
              </Field>
            </div>
          </div>
          <Field label={a.products.uploadImage}>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              className="text-sm"
              disabled={busy}
              onChange={(e) => {
                const selected = e.target.files?.[0] ?? null;
                e.target.value = '';
                void onUpload(selected);
              }}
            />
          </Field>
          <Field label={a.products.imageUrls}>
            {parsedImages.length ? (
              <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {parsedImages.map((url, index) => (
                  <div key={`${url}-${index}`} className="relative overflow-hidden border border-[var(--oc-line)] bg-[var(--oc-bg-secondary)]">
                    <div className="relative aspect-square">
                      {/* Native img — Next/Image can mask 404s as a blank preview tile */}
                      <img
                        src={resolveAdminImageSrc(url)}
                        alt=""
                        className="h-full w-full object-contain p-1"
                      />
                    </div>
                    <button
                      type="button"
                      className="absolute right-1 top-1 bg-[var(--oc-ink)] px-2 py-1 text-[10px] uppercase tracking-[0.14em] text-[var(--oc-bg)]"
                      onClick={() =>
                        setProductForm((prev) => ({
                          ...prev,
                          imagesText: prev.imagesText
                            .split('\n')
                            .map((line) => line.trim())
                            .filter(Boolean)
                            .filter((_, i) => i !== index)
                            .join('\n')
                        }))
                      }
                    >
                      {a.products.removeImage}
                    </button>
                    <p className="truncate px-2 py-1 text-[10px] text-[var(--oc-muted)]">{index + 1}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mb-2 text-xs text-[var(--oc-muted)]">{a.products.noImages}</p>
            )}
            <textarea className="oc-input min-h-24 font-mono text-xs" value={productForm.imagesText} onChange={(e) => setProductForm((p) => ({ ...p, imagesText: e.target.value }))} />
          </Field>
          <div className="flex flex-wrap gap-3">
            <button className="oc-btn-primary" disabled={busy} type="submit">
              {editingProductId ? a.products.saveBtn : a.products.createBtn}
            </button>
            {editingProductId && (
              <button type="button" className="oc-btn-secondary" onClick={onCancelEdit}>
                {a.products.cancelEdit}
              </button>
            )}
          </div>
        </form>
      </section>

      <section>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="oc-eyebrow">{a.products.existing}</h2>
            <p className="mt-1 text-xs text-[var(--oc-muted)]">
              {a.products.catalogSummary
                .replace('{total}', String(productsTotal))
                .replace('{storefront}', String(storefrontVisibleCount))
                .replace('{missing}', String(missingShippingCount))
                .replace('{inactive}', String(unpublishedCount))}
            </p>
          </div>
          <div className="flex flex-col gap-3 sm:items-end">
            <div
              className="inline-flex items-center gap-1 rounded-sm border border-[var(--oc-line)] p-0.5"
              role="group"
              aria-label={a.products.viewLabel}
            >
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-pressed={view === 'list'}
                aria-label={a.products.viewList}
                title={a.products.viewList}
                className={cn(
                  'inline-flex h-9 w-9 items-center justify-center rounded-[2px] transition',
                  view === 'list'
                    ? 'bg-[var(--oc-ink)] text-[var(--oc-paper)]'
                    : 'text-[var(--oc-muted)] hover:text-[var(--oc-ink)]'
                )}
              >
                <AdminListIcon />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-pressed={view === 'grid'}
                aria-label={a.products.viewGrid}
                title={a.products.viewGrid}
                className={cn(
                  'inline-flex h-9 w-9 items-center justify-center rounded-[2px] transition',
                  view === 'grid'
                    ? 'bg-[var(--oc-ink)] text-[var(--oc-paper)]'
                    : 'text-[var(--oc-muted)] hover:text-[var(--oc-ink)]'
                )}
              >
                <AdminGridIcon />
              </button>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--oc-muted)]">
              <input
                type="checkbox"
                checked={showMissingShippingOnly}
                onChange={(e) => setShowMissingShippingOnly(e.target.checked)}
                className="h-4 w-4 accent-[var(--oc-ink)]"
              />
              <span>
                {a.products.showMissingShippingOnly}
                {missingShippingCount > 0 && (
                  <span className="ml-1 text-amber-700">({missingShippingCount})</span>
                )}
              </span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--oc-muted)]">
              <input
                type="checkbox"
                checked={showUnpublishedOnly}
                onChange={(e) => setShowUnpublishedOnly(e.target.checked)}
                className="h-4 w-4 accent-[var(--oc-ink)]"
              />
              <span>
                {a.products.showUnpublishedOnly}
                {unpublishedCount > 0 && (
                  <span className="ml-1 text-slate-600 dark:text-slate-400">({unpublishedCount})</span>
                )}
              </span>
            </label>
          </div>
        </div>

        <div className="mb-6 space-y-3">
          <input
            type="search"
            className="oc-input"
            placeholder={a.products.searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <select className="oc-input" value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)}>
              <option value="">{a.products.filterCategory}: {a.products.filterAll}</option>
              {categories
                .filter((c) => c.slug !== 'sale' && c.slug !== 'antique')
                .map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <select className="oc-input" value={filterSize} onChange={(e) => setFilterSize(e.target.value)}>
              <option value="">{a.products.filterSize}: {a.products.filterAll}</option>
              {facetOptions.sizes.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
            <select className="oc-input" value={filterMaterial} onChange={(e) => setFilterMaterial(e.target.value)}>
              <option value="">{a.products.filterMaterial}: {a.products.filterAll}</option>
              {facetOptions.materials.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
            <select className="oc-input" value={filterColor} onChange={(e) => setFilterColor(e.target.value)}>
              <option value="">{a.products.filterColor}: {a.products.filterAll}</option>
              {facetOptions.colors.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
            <select className="oc-input" value={filterOrigin} onChange={(e) => setFilterOrigin(e.target.value)}>
              <option value="">{a.products.filterOrigin}: {a.products.filterAll}</option>
              {facetOptions.origins.map((v) => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          </div>
          {hasActiveFilters && (
            <div className="flex items-center justify-between gap-3 text-xs text-[var(--oc-muted)]">
              <span>
                {visibleProducts.length} / {products.length}
              </span>
              <button type="button" className="oc-link uppercase tracking-[0.14em]" onClick={clearFilters}>
                {a.products.clearFilters}
              </button>
            </div>
          )}
        </div>

        {!products.length ? (
          <EmptyState text={a.products.empty} />
        ) : visibleProducts.length === 0 ? (
          <EmptyState
            text={
              hasActiveFilters
                ? a.products.emptyFiltered
                : showUnpublishedOnly && !showMissingShippingOnly
                  ? a.products.emptyUnpublished
                  : a.products.emptyMissingShipping
            }
          />
        ) : view === 'list' ? (
          <div className="flex flex-col gap-3">
            {visibleProducts.map((product) => (
              <AdminProductCard
                key={product.id}
                product={product}
                a={a}
                busy={busy}
                variant="list"
                onEdit={onEdit}
                onDelete={onDelete}
                onTogglePublished={onTogglePublished}
              />
            ))}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {visibleProducts.map((product) => (
              <AdminProductCard
                key={product.id}
                product={product}
                a={a}
                busy={busy}
                variant="grid"
                onEdit={onEdit}
                onDelete={onDelete}
                onTogglePublished={onTogglePublished}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function AdminGridIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="3" y="3" width="7" height="7" stroke="currentColor" strokeWidth="1.5" />
      <rect x="14" y="3" width="7" height="7" stroke="currentColor" strokeWidth="1.5" />
      <rect x="3" y="14" width="7" height="7" stroke="currentColor" strokeWidth="1.5" />
      <rect x="14" y="14" width="7" height="7" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function AdminListIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M8 6h13M8 12h13M8 18h13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <rect x="3" y="5" width="2.5" height="2.5" fill="currentColor" />
      <rect x="3" y="11" width="2.5" height="2.5" fill="currentColor" />
      <rect x="3" y="17" width="2.5" height="2.5" fill="currentColor" />
    </svg>
  );
}

function AdminProductCard({
  product,
  a,
  busy,
  variant,
  onEdit,
  onDelete,
  onTogglePublished
}: {
  product: Product;
  a: AdminDict;
  busy: boolean;
  variant: 'grid' | 'list';
  onEdit: (product: Product) => void;
  onDelete: (id: string) => void;
  onTogglePublished: (product: Product) => void;
}) {
  const meta = (
    <p className="mt-1 text-xs text-[var(--oc-muted)]">
      {product.sku} · {product.category.name} ·{' '}
      <ProductPrice price={product.price} compareAtPrice={product.compareAtPrice} />
      {product.isSold ? ` · ${a.products.isSold}` : ''}
      {product.images.length > 0 ? ` · ${product.images.length} img` : ''}
      {[product.attributes.size, product.attributes.material, product.attributes.color]
        .filter(Boolean)
        .map((value) => ` · ${value}`)
        .join('')}
    </p>
  );

  const status = (
    <>
      <p
        className={cn(
          'mt-1 text-[10px] uppercase tracking-[0.12em]',
          product.isPublished ? 'text-green-700' : 'text-slate-600 dark:text-slate-400'
        )}
      >
        {product.isPublished ? a.products.published : a.products.unpublished}
      </p>
      <p
        className={cn(
          'mt-1 text-[10px] uppercase tracking-[0.12em]',
          hasShippingData(product.shipping) ? 'text-green-700' : 'text-amber-700'
        )}
      >
        {hasShippingData(product.shipping) ? a.products.shippingReady : a.products.shippingMissing}
      </p>
    </>
  );

  const actions = (
    <>
      <label
        className={cn(
          'flex items-center gap-2 text-xs text-[var(--oc-muted)]',
          hasShippingData(product.shipping) || product.isPublished
            ? 'cursor-pointer'
            : 'cursor-not-allowed opacity-70'
        )}
      >
        <input
          type="checkbox"
          checked={product.isPublished}
          disabled={busy || (!product.isPublished && !hasShippingData(product.shipping))}
          onChange={() => onTogglePublished(product)}
          className="h-4 w-4 accent-[var(--oc-ink)] disabled:cursor-not-allowed"
        />
        <span>{a.products.isPublished}</span>
      </label>
      <div className="flex flex-wrap gap-4 text-xs uppercase tracking-[0.14em]">
        <button
          type="button"
          className="text-[var(--oc-brand)] hover:underline"
          onClick={() => onEdit(product)}
        >
          {a.products.editBtn}
        </button>
        <button
          type="button"
          className="text-[var(--oc-muted)] hover:text-[var(--oc-ink)] hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          disabled={busy || (!product.isPublished && !hasShippingData(product.shipping))}
          onClick={() => onTogglePublished(product)}
        >
          {product.isPublished ? a.products.unpublishBtn : a.products.publishBtn}
        </button>
        <button
          type="button"
          className="text-red-600 hover:underline dark:text-red-400"
          onClick={() => onDelete(product.id)}
        >
          {a.products.deleteBtn}
        </button>
      </div>
    </>
  );

  if (variant === 'list') {
    return (
      <article className="oc-surface overflow-hidden">
        <div className="flex flex-col sm:flex-row">
          {product.images[0] ? (
            <div className="relative aspect-[4/3] w-full shrink-0 border-b border-[var(--oc-line)] bg-[var(--oc-bg-secondary)] sm:aspect-square sm:w-[180px] sm:border-b-0 sm:border-r md:w-[220px]">
              <img
                src={resolveAdminImageSrc(product.images[0])}
                alt={product.title}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover"
              />
            </div>
          ) : (
            <div className="hidden w-[180px] shrink-0 bg-[var(--oc-bg-secondary)] sm:block md:w-[220px]" />
          )}
          <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center sm:gap-6">
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-base uppercase tracking-[0.06em]">{product.title}</h3>
              {meta}
              {status}
            </div>
            <div className="flex shrink-0 flex-col gap-3 border-t border-[var(--oc-line)] pt-3 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0">
              {actions}
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="oc-surface overflow-hidden">
      {product.images[0] && (
        <div className="relative aspect-[4/3] border-b border-[var(--oc-line)] bg-[var(--oc-bg-secondary)]">
          <img
            src={resolveAdminImageSrc(product.images[0])}
            alt={product.title}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
          />
        </div>
      )}
      <div className="p-4">
        <h3 className="font-display text-base uppercase tracking-[0.06em]">{product.title}</h3>
        {meta}
        {status}
        <div className="mt-3 space-y-3">{actions}</div>
      </div>
    </article>
  );
}

function Field({
  label,
  children,
  highlightMissing = false
}: {
  label: string;
  children: ReactNode;
  highlightMissing?: boolean;
}) {
  return (
    <label className="block space-y-2">
      <span
        className={cn(
          'text-[10px] font-medium uppercase tracking-[0.2em]',
          highlightMissing ? 'text-red-600 dark:text-red-400' : 'text-[var(--oc-muted)]'
        )}
      >
        {label}
      </span>
      {children}
    </label>
  );
}

function MetricCard({ label, value }: { label: string; value: string | number }) {
  return (
    <article className="oc-surface p-5 sm:p-6">
      <p className="oc-eyebrow">{label}</p>
      <p className="mt-3 font-display text-3xl uppercase tracking-[0.06em] text-[var(--oc-ink)]">{value}</p>
    </article>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="oc-surface border-dashed px-6 py-16 text-center">
      <p className="text-sm text-[var(--oc-muted)]">{text}</p>
    </div>
  );
}
