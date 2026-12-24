// Dates are the actual US calendar days, evaluated in the field's Pacific time zone.
// Only this allowlist supplies art, audio, text and colors to the board.
const tracks = {
  christmas: 'Sleigh Bell Rally',
  spark: 'Midnight Run', liberty: 'Skyline Salute', honor: 'Still Waters',
  freedom: 'Open Roads', harvest: 'Harvest Rally', phantom: 'Night Patrol',
  forge: 'The Foundry', bloom: 'Fresh Air', frost: 'Polar Shift', fiesta: 'Sunlit Plaza',
};
const fixed = (m, d) => () => [m, d];
const nth = (m, day, n) => y => {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  return [m, 1 + (day - first + 7) % 7 + 7 * (n - 1)];
};
const memorial = y => [5, 31 - (new Date(Date.UTC(y, 4, 31)).getUTCDay() + 6) % 7];
const entry = (id, name, date, rule, audio, main, alt, label, quiet = false) => ({
  id, name, date, rule, music: 'holiday-' + audio, effect: 'holiday-' + (audio === 'spark' ? 'liberty' : audio) + '-fx',
  track: tracks[audio], main: '#' + main, alt: '#' + alt, label, quiet,
});

export const holidayThemes = [
  entry('new-year', 'New Year’s Day', 'Jan 1', fixed(1,1), 'spark', 'ffd272','76efff','A fresh start'),
  entry('mlk', 'Martin Luther King Jr. Day', 'Third Monday in January', nth(1,1,3), 'freedom', 'fdd591','96c5ff','A day of service', true),
  entry('valentine', 'Valentine’s Day', 'Feb 14', fixed(2,14), 'bloom', 'ff829b','f5acff','Battle buddies'),
  entry('presidents', 'Presidents’ Day', 'Third Monday in February', nth(2,1,3), 'liberty', '86caff','ff757c','Presidential salute'),
  entry('earth', 'Earth Day', 'Apr 22', fixed(4,22), 'bloom', '99ec7e','50d5e9','Protect our field'),
  entry('cinco', 'Cinco de Mayo', 'May 5', fixed(5,5), 'fiesta', 'ffbf51','5be0ba','Celebrating Mexican heritage'),
  entry('mother', 'Mother’s Day', 'Second Sunday in May', nth(5,0,2), 'bloom', 'ff9ad0','ffce84','Celebrating moms'),
  entry('armed-forces', 'Armed Forces Day', 'Third Saturday in May', nth(5,6,3), 'forge', 'c5e283','ffca70','Saluting those who serve'),
  entry('memorial', 'Memorial Day', 'Last Monday in May', memorial, 'honor', 'ff7972','d9c79c','In memory of the fallen', true),
  entry('flag', 'Flag Day', 'Jun 14', fixed(6,14), 'liberty', 'ff767e','78caff','Stars and stripes'),
  entry('juneteenth', 'Juneteenth', 'Jun 19', fixed(6,19), 'freedom', 'ff757b','7cbbff','Freedom Day'),
  entry('father', 'Father’s Day', 'Third Sunday in June', nth(6,0,3), 'forge', '77dfec','fbb66a','Celebrating dads'),
  entry('fourth', 'Independence Day', 'Jul 4', fixed(7,4), 'liberty', 'ff6868','65afff','Fourth of July'),
  entry('labor', 'Labor Day', 'First Monday in September', nth(9,1,1), 'forge', 'ffbb53','74d2ff','Built by American workers'),
  entry('patriot', 'Patriot Day', 'Sep 11', fixed(9,11), 'honor', 'a5d6ff','bfb8ff','We remember', true),
  entry('indigenous', 'Indigenous Peoples’ Day', 'Second Monday in October', nth(10,1,2), 'bloom', 'ffc069','6ed7bd','Honoring Native communities', true),
  entry('halloween', 'Halloween', 'Oct 31', fixed(10,31), 'phantom', 'ff9538','bf8aff','Night patrol'),
  entry('veterans', 'Veterans Day', 'Nov 11', fixed(11,11), 'honor', 'ffcd76','7fc5ff','Honoring all who served', true),
  entry('thanksgiving', 'Thanksgiving', 'Fourth Thursday in November', nth(11,4,4), 'harvest', 'ffab53','f4df75','Grateful for our community'),
  entry('winter', 'Winter Break', 'Dec 21–23 & 27–30', fixed(12,21), 'frost', '8eeeff','a6acff','Winter operations'),
  entry('christmas', 'Christmas', 'Dec 24–26', fixed(12,24), 'christmas', 'ff7a76','62efad','From US Airsoft World'),
  entry('nye', 'New Year’s Eve', 'Dec 31', fixed(12,31), 'spark', 'f7cd6d','cc9cff','Year-end special'),
];

export function holidayForDate(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'standard';
  const [year,month,day] = iso.split('-').map(Number);
  // The fixed federal date takes priority when Father’s Day coincides with Juneteenth.
  return holidayThemes.find(t => {
    const [m,d] = t.rule(year);
    if (month !== m) return false;
    if (t.id === 'christmas') return day >= d && day <= 26;
    if (t.id === 'winter') return (day >= d && day <= 23) || (day >= 27 && day <= 30);
    return day === d;
  })?.id || 'standard';
}
