// Egypt's governorates as they appear in exam file names and ids (YYYY-first-term-<slug>).
// Shared by the statistics page and scripts/import-exam-pdfs.mjs.
export const GOVERNORATES = {
  'القاهرة': 'cairo',
  'الجيزة': 'giza',
  'القليوبية': 'qalyubia',
  'الغربية': 'gharbia',
  'الشرقية': 'sharqia',
  'المنوفية': 'monufia',
  'الدقهلية': 'dakahlia',
  'كفر الشيخ': 'kafr-el-sheikh',
  'الإسماعيلية': 'ismailia',
  'الوادي الجديد': 'new-valley',
  'مطروح': 'matrouh',
  'الفيوم': 'fayoum',
  'بني سويف': 'beni-suef',
  'المنيا': 'minya',
  'أسيوط': 'assiut',
  'قنا': 'qena',
  'الأقصر': 'luxor',
  'الإسكندرية': 'alexandria',
  'البحيرة': 'beheira',
  'سوهاج': 'sohag',
  'البحر الأحمر': 'red-sea',
  'دمياط': 'damietta',
  'أسوان': 'aswan',
}

// «قطاع …» papers are set nationwide by the institutes sector, not by one region
export const SECTORS = {
  'المعاهد الأزهرية': 'azhar-institutes',
}

// slug → Arabic name, for both governorates and sectors
export const REGION_NAMES = Object.fromEntries(
  Object.entries({ ...GOVERNORATES, ...SECTORS }).map(([name, slug]) => [slug, name]),
)
