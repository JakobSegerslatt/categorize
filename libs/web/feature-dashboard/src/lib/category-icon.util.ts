const CATEGORY_ICON_BY_KEY: Record<string, string> = {
  food: 'restaurant',
  housing: 'home',
  transport: 'directions_car',
  health: 'medical_services',
  household: 'cleaning_services',
  entertainment: 'movie',
  'personal-care': 'spa',
  other: 'more_horiz',
  vegetables: 'eco',
  fruit: 'nutrition',
  dairy: 'egg',
  'meat-fish': 'set_meal',
  snacks: 'cookie',
  rent: 'apartment',
  electricity: 'bolt',
  internet: 'wifi',
  'public-transport': 'directions_bus',
  fuel: 'local_gas_station',
  pharmacy: 'vaccines',
  cleaning: 'mop',
  streaming: 'play_circle',
  alcohol: 'liquor',
  beer: 'sports_bar',
  restaurant: 'restaurant_menu',
  __other_parents__: 'folder_open',
};

const FALLBACK_ICONS = [
  'category',
  'shopping_bag',
  'savings',
  'receipt_long',
  'storefront',
  'local_mall',
  'payments',
  'account_balance_wallet',
] as const;

export function categoryMaterialIcon(key: string): string {
  return CATEGORY_ICON_BY_KEY[key] ?? fallbackCategoryIcon(key);
}

function fallbackCategoryIcon(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  }
  const index =
    ((h % FALLBACK_ICONS.length) + FALLBACK_ICONS.length) %
    FALLBACK_ICONS.length;
  return FALLBACK_ICONS[index];
}

/** Stable tone 0–7 for icon background variants. */
export function categoryToneIndex(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  }
  return ((h % 8) + 8) % 8;
}
