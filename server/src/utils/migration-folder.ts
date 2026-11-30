import { join } from 'node:path';

const months = [
  '01_Januar',
  '02_Februar',
  '03_März',
  '04_April',
  '05_Mai',
  '06_Juni',
  '07_Juli',
  '08_August',
  '09_September',
  '10_Oktober',
  '11_November',
  '12_Dezember',
];

// The caller supplies the calendar date resolved for Photo Info -> Details.
export function migrationFolder(root: string, year: number, month: number, customName = '') {
  if (!Number.isInteger(year) || year < 1 || year > 9999 || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error('Invalid capture date');
  }

  if (customName && (!customName.trim() || /[<>:"/\\|?*\u0000-\u001f]|[. ]$/u.test(customName))) {
    throw new Error('Invalid custom folder name');
  }

  return join(root, String(year).padStart(4, '0'), customName || months[month - 1]);
}
