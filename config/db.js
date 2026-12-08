import fs from 'fs';
import mongoose from 'mongoose';
import { Category } from '../models/Category.js';
import { Enquiry } from '../models/Enquiry.js';
import { Product } from '../models/Product.js';
import { SiteConfig } from '../models/SiteConfig.js';
import { INITIAL_STORE_DATA } from '../seed.js';
import { DATA_DIR, STORE_PATH } from './paths.js';

let mongoConnected = false;
const ADDED_CORE_SERVICE_IDS = new Set(['srv-loan', 'srv-insurance']);
const LEGACY_HOMEPAGE_DEFAULTS = {
  heroHeading: 'Find Your Luxury Car Parts',
  heroSubtitle: 'Discover New & Used Luxury Car Spare Parts',
  categoriesHeading: 'Categories',
  featuredHeading: 'Featured Spare Parts',
  seoTitle: 'Rawal Motor — Luxury Car Spare Parts & Scrap Specialists',
  seoDescription:
    'Discover genuine new and inspected used luxury car spare parts for Mercedes, BMW, Audi, Range Rover, and Porsche, plus instant scrap car purchase.',
  seoKeywords: 'luxury car spare parts, used OEM car parts, luxury car scrap buyer, Rawal Motor',
};

function mergeAddedCoreServices(existingServices) {
  const services = Array.isArray(existingServices) ? existingServices : [];
  const existingIds = new Set(services.map((service) => service.id));
  const additions = INITIAL_STORE_DATA.settings.services.filter(
    (service) => ADDED_CORE_SERVICE_IDS.has(service.id) && !existingIds.has(service.id)
  );
  return { services: [...services, ...additions], changed: additions.length > 0 };
}

export function migrateHomepageSeoDefaults(settings) {
  const updated = {
    ...settings,
    homepage: { ...(settings.homepage ?? {}) },
  };
  let changed = false;

  const updateDefault = (target, key, legacyValue, newValue) => {
    if (target[key] === legacyValue) {
      target[key] = newValue;
      changed = true;
    }
  };

  updateDefault(
    updated,
    'heroHeading',
    LEGACY_HOMEPAGE_DEFAULTS.heroHeading,
    INITIAL_STORE_DATA.settings.heroHeading
  );
  updateDefault(
    updated,
    'heroSubtitle',
    LEGACY_HOMEPAGE_DEFAULTS.heroSubtitle,
    INITIAL_STORE_DATA.settings.heroSubtitle
  );
  updateDefault(
    updated.homepage,
    'categoriesHeading',
    LEGACY_HOMEPAGE_DEFAULTS.categoriesHeading,
    INITIAL_STORE_DATA.settings.homepage.categoriesHeading
  );
  updateDefault(
    updated.homepage,
    'featuredHeading',
    LEGACY_HOMEPAGE_DEFAULTS.featuredHeading,
    INITIAL_STORE_DATA.settings.homepage.featuredHeading
  );

  const homeSeoDefaults = INITIAL_STORE_DATA.settings.seoPages.find(
    (page) => page.pageKey === 'home'
  );
  if (Array.isArray(settings.seoPages) && homeSeoDefaults) {
    updated.seoPages = settings.seoPages.map((page) => {
      if (page.pageKey !== 'home') return page;
      const migratedPage = { ...page };
      updateDefault(migratedPage, 'title', LEGACY_HOMEPAGE_DEFAULTS.seoTitle, homeSeoDefaults.title);
      updateDefault(
        migratedPage,
        'description',
        LEGACY_HOMEPAGE_DEFAULTS.seoDescription,
        homeSeoDefaults.description
      );
      updateDefault(
        migratedPage,
        'keywords',
        LEGACY_HOMEPAGE_DEFAULTS.seoKeywords,
        homeSeoDefaults.keywords
      );
      return migratedPage;
    });
  }

  return { settings: updated, changed };
}

export function getStorageMode() {
  return mongoConnected ? 'mongodb' : 'local';
}

export async function initDatabase() {
  const uri = process.env.MONGODB_URI?.trim();
  if (uri) {
    try {
      await mongoose.connect(uri, {
        dbName: process.env.MONGODB_DB_NAME?.trim() || 'rawal_motor',
        serverSelectionTimeoutMS: 8000,
      });
      mongoConnected = true;
      await ensureMongoSeed();
      return 'mongodb';
    } catch (err) {
      console.warn('MongoDB connection failed, falling back to local store:', err?.message || err);
    }
  }
  ensureLocalStore();
  return 'local';
}

function ensureLocalStore() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(STORE_PATH, JSON.stringify(INITIAL_STORE_DATA, null, 2), 'utf-8');
    return structuredClone(INITIAL_STORE_DATA);
  }
  const raw = fs.readFileSync(STORE_PATH, 'utf-8');
  const store = JSON.parse(raw);
  const existingSettings = store.settings && typeof store.settings === 'object' ? store.settings : {};
  const seoMigration = migrateHomepageSeoDefaults(existingSettings);
  const { services, changed: servicesChanged } = mergeAddedCoreServices(seoMigration.settings.services);
  if (seoMigration.changed || servicesChanged) {
    store.settings = { ...seoMigration.settings, services };
    writeLocalStore(store);
  }
  return store;
}

function writeLocalStore(data) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

async function ensureMongoSeed() {
  const config = await SiteConfig.findOne({ key: 'primary' }).lean();
  if (!config) {
    await SiteConfig.create({
      key: 'primary',
      settings: INITIAL_STORE_DATA.settings,
      adminPasswordHash: '',
    });
    await Category.insertMany(INITIAL_STORE_DATA.categories);
    await Product.insertMany(INITIAL_STORE_DATA.products);
    await Enquiry.insertMany(INITIAL_STORE_DATA.enquiries);
    return;
  }

  const existingSettings =
    config.settings && typeof config.settings === 'object' ? config.settings : {};
  const seoMigration = migrateHomepageSeoDefaults(existingSettings);
  const { services, changed: servicesChanged } = mergeAddedCoreServices(seoMigration.settings.services);
  if (seoMigration.changed || servicesChanged) {
    await SiteConfig.updateOne(
      { key: 'primary' },
      { $set: { settings: { ...seoMigration.settings, services } } }
    );
  }
}

export async function getSettings() {
  if (mongoConnected) {
    const doc = await SiteConfig.findOne({ key: 'primary' }).lean();
    return doc?.settings ?? INITIAL_STORE_DATA.settings;
  }
  return ensureLocalStore().settings;
}

export async function updateSettings(next) {
  if (mongoConnected) {
    await SiteConfig.updateOne({ key: 'primary' }, { $set: { settings: next } }, { upsert: true });
    return next;
  }
  const store = ensureLocalStore();
  store.settings = next;
  writeLocalStore(store);
  return next;
}

export async function listCategories() {
  if (mongoConnected) {
    return Category.find().sort({ order: 1 }).lean();
  }
  return [...ensureLocalStore().categories].sort((a, b) => a.order - b.order);
}

export async function saveCategory(cat) {
  if (mongoConnected) {
    await Category.updateOne({ id: cat.id }, { $set: cat }, { upsert: true });
    return cat;
  }
  const store = ensureLocalStore();
  const idx = store.categories.findIndex((c) => c.id === cat.id);
  if (idx >= 0) store.categories[idx] = cat;
  else store.categories.push(cat);
  writeLocalStore(store);
  return cat;
}

export async function reorderCategories(orderedIds) {
  const categories = await listCategories();
  const orderMap = new Map(orderedIds.map((id, index) => [id, index + 1]));
  const updated = categories
    .map((c) => ({ ...c, order: orderMap.get(c.id) ?? c.order + 100 }))
    .sort((a, b) => a.order - b.order);

  if (mongoConnected) {
    await Promise.all(
      updated.map((c) => Category.updateOne({ id: c.id }, { $set: { order: c.order } }))
    );
    return updated;
  }
  const store = ensureLocalStore();
  store.categories = updated;
  writeLocalStore(store);
  return updated;
}

export async function deleteCategory(id) {
  if (mongoConnected) {
    const res = await Category.deleteOne({ id });
    return res.deletedCount > 0;
  }
  const store = ensureLocalStore();
  const before = store.categories.length;
  store.categories = store.categories.filter((c) => c.id !== id);
  writeLocalStore(store);
  return store.categories.length < before;
}

export async function listProducts(includeHidden = false) {
  if (mongoConnected) {
    const query = includeHidden ? {} : { visible: true };
    return Product.find(query).sort({ createdAt: -1 }).lean();
  }
  const all = ensureLocalStore().products;
  return includeHidden ? all : all.filter((p) => p.visible);
}

export async function getProductBySlug(slug, includeHidden = false) {
  const products = await listProducts(includeHidden);
  return products.find((p) => p.slug === slug || p.id === slug) ?? null;
}

export async function saveProduct(product) {
  if (mongoConnected) {
    await Product.updateOne({ id: product.id }, { $set: product }, { upsert: true });
    return product;
  }
  const store = ensureLocalStore();
  const idx = store.products.findIndex((p) => p.id === product.id);
  if (idx >= 0) store.products[idx] = product;
  else store.products.unshift(product);
  writeLocalStore(store);
  return product;
}

export async function deleteProduct(id) {
  if (mongoConnected) {
    const res = await Product.deleteOne({ id });
    return res.deletedCount > 0;
  }
  const store = ensureLocalStore();
  const before = store.products.length;
  store.products = store.products.filter((p) => p.id !== id);
  writeLocalStore(store);
  return store.products.length < before;
}

export async function listEnquiries() {
  if (mongoConnected) {
    return Enquiry.find().sort({ createdAt: -1 }).lean();
  }
  return [...ensureLocalStore().enquiries].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function createEnquiry(enquiry) {
  if (mongoConnected) {
    await Enquiry.create(enquiry);
    return enquiry;
  }
  const store = ensureLocalStore();
  store.enquiries.unshift(enquiry);
  writeLocalStore(store);
  return enquiry;
}

export async function updateEnquiryStatus(id, status) {
  if (mongoConnected) {
    await Enquiry.updateOne({ id }, { $set: { status } });
    return Enquiry.findOne({ id }).lean();
  }
  const store = ensureLocalStore();
  const item = store.enquiries.find((e) => e.id === id);
  if (!item) return null;
  item.status = status;
  writeLocalStore(store);
  return item;
}

export async function deleteEnquiry(id) {
  if (mongoConnected) {
    const res = await Enquiry.deleteOne({ id });
    return res.deletedCount > 0;
  }
  const store = ensureLocalStore();
  const before = store.enquiries.length;
  store.enquiries = store.enquiries.filter((e) => e.id !== id);
  writeLocalStore(store);
  return store.enquiries.length < before;
}

export async function getAdminPasswordHash() {
  if (mongoConnected) {
    const doc = await SiteConfig.findOne({ key: 'primary' }).lean();
    return doc?.adminPasswordHash ?? '';
  }
  return ensureLocalStore().adminPasswordHash ?? '';
}

export async function setAdminPasswordHash(hash) {
  if (mongoConnected) {
    await SiteConfig.updateOne({ key: 'primary' }, { $set: { adminPasswordHash: hash } });
    return;
  }
  const store = ensureLocalStore();
  store.adminPasswordHash = hash;
  writeLocalStore(store);
}
