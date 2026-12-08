import crypto from 'crypto';
import { Router } from 'express';
import {
  deleteCategory,
  deleteEnquiry,
  deleteProduct,
  getSettings,
  listCategories,
  listEnquiries,
  listProducts,
  reorderCategories,
  saveCategory,
  saveProduct,
  updateEnquiryStatus,
  updateSettings,
} from '../config/db.js';
import {
  authenticateAdmin,
  claimFirstRunAdmin,
  getAuthStatus,
  requireAdmin,
} from '../middleware/auth.js';
import {
  cleanupReplacedCloudinaryImages,
  CloudinaryNotConfiguredError,
  CloudinaryUploadError,
  parseCloudinaryImageUrl,
  uploadCloudinaryImage,
} from '../services/cloudinary.js';
import { ImagePayloadError, parseImageDataUrl } from '../utils/image-upload.js';
import { cleanText, isSafeMediaUrl, slugify } from '../utils/sanitize.js';

export const adminRouter = Router();

adminRouter.get('/auth/status', async (_req, res) => {
  const status = await getAuthStatus();
  res.json(status);
});

adminRouter.post('/auth/setup', async (req, res) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const result = await claimFirstRunAdmin(password);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ token: result.token });
});

adminRouter.post('/auth/login', async (req, res) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const token = await authenticateAdmin(password);
  if (!token) {
    res.status(401).json({ error: 'Invalid admin password.' });
    return;
  }
  res.json({ token });
});

adminRouter.get('/auth/verify', requireAdmin, (_req, res) => {
  res.json({ valid: true });
});

adminRouter.use(requireAdmin);

adminRouter.get('/dashboard', async (_req, res) => {
  try {
    const [products, categories, enquiries, settings] = await Promise.all([
      listProducts(true),
      listCategories(),
      listEnquiries(),
      getSettings(),
    ]);
    res.json({
      stats: {
        totalProducts: products.length,
        totalCategories: categories.length,
        totalEnquiries: enquiries.length,
        pendingEnquiries: enquiries.filter((e) => e.status === 'new').length,
      },
      recentEnquiries: enquiries.slice(0, 6),
      products,
      categories,
      enquiries,
      settings,
    });
  } catch {
    res.status(500).json({ error: 'Failed to load admin dashboard.' });
  }
});

export async function handleAdminImageUpload(req, res) {
  let image;
  try {
    image = parseImageDataUrl(req.body?.dataUrl);
  } catch (error) {
    if (error instanceof ImagePayloadError) {
      res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
      });
      return;
    }
    res.status(400).json({
      success: false,
      error: 'Invalid image payload.',
      code: 'INVALID_IMAGE_PAYLOAD',
    });
    return;
  }

  try {
    const uploaded = await uploadCloudinaryImage(image.buffer, image.format);
    res.status(201).json({
      success: true,
      url: uploaded.secure_url,
      secure_url: uploaded.secure_url,
      public_id: uploaded.public_id,
    });
  } catch (error) {
    if (error instanceof CloudinaryNotConfiguredError) {
      res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
      });
      return;
    }
    if (error instanceof CloudinaryUploadError) {
      console.error('Cloudinary image upload failed.', error.logDetails);
      res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
      });
      return;
    }
    console.error('Unexpected Cloudinary upload error.', {
      name: typeof error?.name === 'string' ? error.name : 'UnknownError',
      code: typeof error?.code === 'string' ? error.code : 'UNKNOWN',
    });
    res.status(502).json({
      success: false,
      error: 'Unexpected Cloudinary upload error. Check backend logs.',
      code: 'CLOUDINARY_UPLOAD_FAILED',
    });
  }
}

adminRouter.post('/upload', handleAdminImageUpload);

adminRouter.post('/products', async (req, res) => {
  try {
    const name = cleanText(req.body?.name, 160);
    if (!name) {
      res.status(400).json({ error: 'Product name is required.' });
      return;
    }
    const categories = await listCategories();
    const [allProducts, settings] = await Promise.all([listProducts(true), getSettings()]);
    const categoryId = cleanText(req.body?.categoryId, 80) || categories[0]?.id || 'cat-engine';
    const matchedCat = categories.find((c) => c.id === categoryId);
    const id = cleanText(req.body?.id, 80) || `prod-${crypto.randomUUID().slice(0, 8)}`;
    const slug = slugify(cleanText(req.body?.slug, 140) || name) || id;

    const rawImages = Array.isArray(req.body?.images) ? req.body.images : [];
    const images = rawImages.map(isSafeMediaUrl).filter(Boolean);
    const existingProduct = allProducts.find((item) => item.id === id);
    const productImages =
      images.length > 0
        ? images
        : [matchedCat?.image || '/src/assets/images/part_engine_gearbox_1796107114138.jpg'];

    const rawBrands = Array.isArray(req.body?.compatibleBrands)
      ? req.body.compatibleBrands
      : String(req.body?.compatibleBrands ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

    const product = {
      id,
      name,
      slug,
      description: cleanText(req.body?.description, 2000) || 'Genuine inspected luxury vehicle part.',
      condition: req.body?.condition === 'new' ? 'new' : 'used',
      categoryId,
      categoryName: matchedCat?.name || cleanText(req.body?.categoryName, 100) || 'Spare Parts',
      compatibleBrands: rawBrands.map((b) => cleanText(b, 60)).filter(Boolean),
      compatibleModels: cleanText(req.body?.compatibleModels, 200) || 'Multiple Luxury Models',
      oemPartNumber: cleanText(req.body?.oemPartNumber, 80),
      images: productImages,
      cloudinaryPublicIds: productImages
        .map((url) => parseCloudinaryImageUrl(url)?.publicId)
        .filter(Boolean),
      imageAlt: cleanText(req.body?.imageAlt, 180) || name,
      visible: req.body?.visible !== false,
      featured: Boolean(req.body?.featured),
      inStock: req.body?.inStock !== false,
      warranty: cleanText(req.body?.warranty, 100) || '30-Day Fitment Guarantee',
      createdAt: cleanText(req.body?.createdAt, 40) || new Date().toISOString(),
    };

    const saved = await saveProduct(product);
    const retainedImages = [
      ...product.images,
      ...allProducts.filter((item) => item.id !== id).flatMap((item) => item.images ?? []),
      ...categories.map((category) => category.image),
      settings.logoUrl,
      settings.heroImage,
    ].filter(Boolean);
    const warning = await cleanupReplacedCloudinaryImages(
      existingProduct?.images ?? [],
      retainedImages
    );
    res.json({ product: saved, ...(warning ? { warning } : {}) });
  } catch {
    res.status(500).json({ error: 'Unable to save product.' });
  }
});

adminRouter.delete('/products/:id', async (req, res) => {
  const ok = await deleteProduct(cleanText(req.params.id, 80));
  res.json({ ok });
});

adminRouter.post('/categories', async (req, res) => {
  try {
    const name = cleanText(req.body?.name, 100);
    if (!name) {
      res.status(400).json({ error: 'Category name is required.' });
      return;
    }
    const [existing, allProducts, settings] = await Promise.all([
      listCategories(),
      listProducts(true),
      getSettings(),
    ]);
    const id = cleanText(req.body?.id, 80) || `cat-${crypto.randomUUID().slice(0, 8)}`;
    const previousCategory = existing.find((item) => item.id === id);
    const image = isSafeMediaUrl(req.body?.image) || '/src/assets/images/part_engine_gearbox_1796107114138.jpg';
    const category = {
      id,
      name,
      slug: slugify(cleanText(req.body?.slug, 100) || name) || id,
      image,
      imagePublicId: parseCloudinaryImageUrl(image)?.publicId || '',
      imageAlt: cleanText(req.body?.imageAlt, 160) || name,
      itemCount: Number.isFinite(Number(req.body?.itemCount)) ? Math.max(0, Number(req.body.itemCount)) : 0,
      order: Number.isFinite(Number(req.body?.order)) ? Number(req.body.order) : existing.length + 1,
      showOnHome: req.body?.showOnHome !== false,
    };
    const saved = await saveCategory(category);
    const retainedImages = [
      image,
      ...existing.filter((item) => item.id !== id).map((item) => item.image),
      ...allProducts.flatMap((item) => item.images ?? []),
      settings.logoUrl,
      settings.heroImage,
    ].filter(Boolean);
    const warning = await cleanupReplacedCloudinaryImages(
      previousCategory?.image ? [previousCategory.image] : [],
      retainedImages
    );
    res.json({ category: saved, ...(warning ? { warning } : {}) });
  } catch {
    res.status(500).json({ error: 'Unable to save category.' });
  }
});

adminRouter.post('/categories/reorder', async (req, res) => {
  const orderedIds = Array.isArray(req.body?.orderedIds)
    ? req.body.orderedIds.map((id) => cleanText(id, 80)).filter(Boolean)
    : [];
  const categories = await reorderCategories(orderedIds);
  res.json({ categories });
});

adminRouter.delete('/categories/:id', async (req, res) => {
  const ok = await deleteCategory(cleanText(req.params.id, 80));
  res.json({ ok });
});

adminRouter.put('/settings', async (req, res) => {
  try {
    const current = await getSettings();
    const payload = req.body && typeof req.body === 'object' ? req.body : {};
    const updated = {
      ...current,
      brandName: cleanText(payload.brandName, 80) || current.brandName,
      logoUrl: payload.logoUrl !== undefined ? isSafeMediaUrl(payload.logoUrl) : current.logoUrl,
      contactPhone: cleanText(payload.contactPhone, 40) || current.contactPhone,
      whatsappNumber: cleanText(payload.whatsappNumber, 30).replace(/\D/g, '') || current.whatsappNumber,
      email: cleanText(payload.email, 120) || current.email,
      address: cleanText(payload.address, 240) || current.address,
      locations: Array.isArray(payload.locations)
        ? payload.locations.map((l) => cleanText(l, 80)).filter(Boolean)
        : current.locations,
      defaultLocation: cleanText(payload.defaultLocation, 80) || current.defaultLocation,
      heroHeading: cleanText(payload.heroHeading, 120) || current.heroHeading,
      heroSubtitle: cleanText(payload.heroSubtitle, 180) || current.heroSubtitle,
      heroImage: isSafeMediaUrl(payload.heroImage) || current.heroImage,
      heroImageAlt: cleanText(payload.heroImageAlt, 180) || current.heroImageAlt,
      socialLinks: payload.socialLinks
        ? {
            instagram: isSafeMediaUrl(payload.socialLinks.instagram) || current.socialLinks.instagram,
            facebook: isSafeMediaUrl(payload.socialLinks.facebook) || current.socialLinks.facebook,
            youtube: isSafeMediaUrl(payload.socialLinks.youtube) || current.socialLinks.youtube,
          }
        : current.socialLinks,
      homepage: payload.homepage ? { ...current.homepage, ...payload.homepage } : current.homepage,
      services: Array.isArray(payload.services) ? payload.services : current.services,
      whyChoose: Array.isArray(payload.whyChoose) ? payload.whyChoose : current.whyChoose,
      seoPages: Array.isArray(payload.seoPages) ? payload.seoPages : current.seoPages,
    };
    const [categories, products] = await Promise.all([listCategories(), listProducts(true)]);
    const saved = await updateSettings(updated);
    const warning = await cleanupReplacedCloudinaryImages(
      [current.logoUrl, current.heroImage].filter(Boolean),
      [
        updated.logoUrl,
        updated.heroImage,
        ...categories.map((category) => category.image),
        ...products.flatMap((product) => product.images ?? []),
      ].filter(Boolean)
    );
    res.json({ settings: saved, ...(warning ? { warning } : {}) });
  } catch {
    res.status(500).json({ error: 'Unable to update site settings.' });
  }
});

adminRouter.patch('/enquiries/:id', async (req, res) => {
  const status = cleanText(req.body?.status, 20);
  if (!['new', 'contacted', 'quoted', 'closed'].includes(status)) {
    res.status(400).json({ error: 'Invalid status.' });
    return;
  }
  const updated = await updateEnquiryStatus(cleanText(req.params.id, 80), status);
  if (!updated) {
    res.status(404).json({ error: 'Enquiry not found.' });
    return;
  }
  res.json({ enquiry: updated });
});

adminRouter.delete('/enquiries/:id', async (req, res) => {
  const ok = await deleteEnquiry(cleanText(req.params.id, 80));
  res.json({ ok });
});
