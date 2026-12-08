import crypto from 'crypto';
import { Router } from 'express';
import {
  createEnquiry,
  getProductBySlug,
  getSettings,
  listCategories,
  listProducts,
} from '../config/db.js';
import { cleanText } from '../utils/sanitize.js';

export const publicRouter = Router();

publicRouter.get('/site', async (_req, res) => {
  try {
    const [settings, categories, products] = await Promise.all([
      getSettings(),
      listCategories(),
      listProducts(false),
    ]);
    const featuredProducts = products.filter((p) => p.featured).slice(0, 8);
    const notifications = [
      {
        id: 'notif-stock',
        title: `${products.length} Verified OEM Parts In Stock`,
        time: 'Live Inventory',
        href: '/products',
      },
      {
        id: 'notif-scrap',
        title: 'Same-Day Luxury Scrap Valuation Active',
        time: 'Express Quote',
        href: '/scrap-purchase',
      },
    ];
    res.json({ settings, categories, products, featuredProducts, notifications });
  } catch (err) {
    console.error('Failed to load site data:', err);
    res.status(500).json({ error: 'Unable to load storefront configuration.' });
  }
});

publicRouter.get('/categories', async (_req, res) => {
  try {
    const categories = await listCategories();
    res.json({ categories });
  } catch {
    res.status(500).json({ error: 'Unable to fetch categories.' });
  }
});

publicRouter.get('/products', async (req, res) => {
  try {
    const all = await listProducts(false);
    const q = cleanText(req.query.q, 120).toLowerCase();
    const category = cleanText(req.query.category, 80).toLowerCase();
    const condition = cleanText(req.query.condition, 20).toLowerCase();
    const brand = cleanText(req.query.brand, 60).toLowerCase();

    const filtered = all.filter((item) => {
      if (condition === 'new' || condition === 'used') {
        if (item.condition !== condition) return false;
      }
      if (category) {
        const matchCat =
          item.categoryId.toLowerCase() === category ||
          item.categoryName.toLowerCase().includes(category) ||
          item.categoryId.toLowerCase().replace('cat-', '') === category;
        if (!matchCat) return false;
      }
      if (brand) {
        const hasBrand =
          item.compatibleBrands.some((b) => b.toLowerCase().includes(brand)) ||
          item.compatibleModels.toLowerCase().includes(brand);
        if (!hasBrand) return false;
      }
      if (q) {
        const haystack = [
          item.name,
          item.description,
          item.compatibleModels,
          item.oemPartNumber,
          item.categoryName,
          ...item.compatibleBrands,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    res.json({ products: filtered });
  } catch {
    res.status(500).json({ error: 'Unable to fetch products.' });
  }
});

publicRouter.get('/products/:slug', async (req, res) => {
  try {
    const slug = cleanText(req.params.slug, 140);
    const product = await getProductBySlug(slug, false);
    if (!product) {
      res.status(404).json({ error: 'Spare part not found.' });
      return;
    }
    res.json({ product });
  } catch {
    res.status(500).json({ error: 'Unable to fetch product.' });
  }
});

publicRouter.post('/enquiries', async (req, res) => {
  try {
    const rawType = cleanText(req.body?.type, 20);
    const type = rawType === 'scrap' || rawType === 'general' ? rawType : 'part';
    const customerName = cleanText(req.body?.customerName, 120);
    const phone = cleanText(req.body?.phone, 40);
    const email = cleanText(req.body?.email, 120);
    const productId = cleanText(req.body?.productId, 80);
    const productName = cleanText(req.body?.productName, 180);
    const carBrand = cleanText(req.body?.carBrand, 80);
    const carModel = cleanText(req.body?.carModel, 100);
    const carYear = cleanText(req.body?.carYear, 20);
    const message = cleanText(req.body?.message, 1200);

    if (!customerName || !phone || !carBrand || !carModel) {
      res.status(400).json({ error: 'Name, phone number, car brand, and car model are required.' });
      return;
    }

    const enquiry = await createEnquiry({
      id: `enq-${crypto.randomUUID().slice(0, 8)}`,
      type,
      customerName,
      phone,
      email,
      productId,
      productName,
      carBrand,
      carModel,
      carYear,
      message,
      status: 'new',
      createdAt: new Date().toISOString(),
    });

    res.status(201).json({ enquiry });
  } catch {
    res.status(500).json({ error: 'Unable to submit enquiry.' });
  }
});
