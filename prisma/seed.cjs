const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const topLevelCategories = [
  { key: 'food', displayNameSv: 'Mat' },
  { key: 'housing', displayNameSv: 'Boende' },
  { key: 'transport', displayNameSv: 'Transport' },
  { key: 'health', displayNameSv: 'Hälsa' },
  { key: 'household', displayNameSv: 'Hushåll' },
  { key: 'entertainment', displayNameSv: 'Nöje' },
  { key: 'personal-care', displayNameSv: 'Personlig vård' },
  { key: 'other', displayNameSv: 'Övrigt' },
];

const childCategories = [
  { key: 'vegetables', displayNameSv: 'Grönsaker', parentKey: 'food' },
  { key: 'fruit', displayNameSv: 'Frukt', parentKey: 'food' },
  { key: 'dairy', displayNameSv: 'Mejeri', parentKey: 'food' },
  { key: 'meat-fish', displayNameSv: 'Kött och fisk', parentKey: 'food' },
  { key: 'snacks', displayNameSv: 'Snacks', parentKey: 'food' },
  { key: 'rent', displayNameSv: 'Hyra', parentKey: 'housing' },
  { key: 'electricity', displayNameSv: 'El', parentKey: 'housing' },
  { key: 'internet', displayNameSv: 'Internet', parentKey: 'housing' },
  {
    key: 'public-transport',
    displayNameSv: 'Kollektivtrafik',
    parentKey: 'transport',
  },
  { key: 'fuel', displayNameSv: 'Bränsle', parentKey: 'transport' },
  { key: 'pharmacy', displayNameSv: 'Apotek', parentKey: 'health' },
  { key: 'cleaning', displayNameSv: 'Städning', parentKey: 'household' },
  { key: 'streaming', displayNameSv: 'Streaming', parentKey: 'entertainment' },
];

async function upsertCategory({ key, displayNameSv, parentCategoryId = null }) {
  return prisma.category.upsert({
    where: { key },
    update: { displayNameSv, parentCategoryId },
    create: { key, displayNameSv, parentCategoryId },
  });
}

async function main() {
  await prisma.user.upsert({
    where: { email: 'demo@categorize.local' },
    update: {
      authProviderId: 'demo-user',
    },
    create: {
      email: 'demo@categorize.local',
      authProviderId: 'demo-user',
    },
  });

  const parentMap = new Map();

  for (const category of topLevelCategories) {
    const saved = await upsertCategory(category);
    parentMap.set(saved.key, saved.id);
  }

  for (const category of childCategories) {
    const parentCategoryId = parentMap.get(category.parentKey);
    if (!parentCategoryId) {
      throw new Error(`Missing parent category: ${category.parentKey}`);
    }

    await upsertCategory({
      key: category.key,
      displayNameSv: category.displayNameSv,
      parentCategoryId,
    });
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
    await pool.end();
    console.log('Category seed completed.');
  })
  .catch(async (error) => {
    await prisma.$disconnect();
    await pool.end();
    console.error(error);
    process.exit(1);
  });
