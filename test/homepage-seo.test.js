import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_STORE_DATA } from '../seed.js';
import { migrateHomepageSeoDefaults } from '../config/db.js';

const LEGACY_SEO_PAGE = {
  pageKey: 'home',
  title: 'Rawal Motor — Luxury Car Spare Parts & Scrap Specialists',
  description:
    'Discover genuine new and inspected used luxury car spare parts for Mercedes, BMW, Audi, Range Rover, and Porsche, plus instant scrap car purchase.',
  keywords: 'luxury car spare parts, used OEM car parts, luxury car scrap buyer, Rawal Motor',
};

function createLegacySettings() {
  return {
    ...INITIAL_STORE_DATA.settings,
    heroHeading: 'Find Your Luxury Car Parts',
    heroSubtitle: 'Discover New & Used Luxury Car Spare Parts',
    homepage: {
      ...INITIAL_STORE_DATA.settings.homepage,
      categoriesHeading: 'Categories',
      featuredHeading: 'Featured Spare Parts',
    },
    seoPages: [LEGACY_SEO_PAGE],
  };
}

test('migrates only unchanged starter homepage SEO values', () => {
  const result = migrateHomepageSeoDefaults(createLegacySettings());
  const homeSeo = result.settings.seoPages[0];

  assert.equal(result.changed, true);
  assert.equal(result.settings.heroHeading, INITIAL_STORE_DATA.settings.heroHeading);
  assert.equal(
    result.settings.homepage.categoriesHeading,
    INITIAL_STORE_DATA.settings.homepage.categoriesHeading
  );
  assert.equal(homeSeo.title, INITIAL_STORE_DATA.settings.seoPages[0].title);
  assert.equal(homeSeo.description, INITIAL_STORE_DATA.settings.seoPages[0].description);
});

test('preserves homepage SEO fields customized in the admin panel', () => {
  const settings = createLegacySettings();
  settings.heroHeading = 'Custom homepage heading';
  settings.seoPages[0] = { ...LEGACY_SEO_PAGE, title: 'Custom SEO title' };

  const result = migrateHomepageSeoDefaults(settings);

  assert.equal(result.settings.heroHeading, 'Custom homepage heading');
  assert.equal(result.settings.seoPages[0].title, 'Custom SEO title');
  assert.equal(result.settings.seoPages[0].description, INITIAL_STORE_DATA.settings.seoPages[0].description);
});
