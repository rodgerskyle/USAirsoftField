// Transparent emblems for the TV and the smaller admin swatches. Keep all
// geometry here, with no document-wide IDs, external resources or user markup.
const main = 'var(--hol-main)', alt = 'var(--hol-alt)', white = '#fff';
const shape = (color, d) => `<path fill="${color}" fill-rule="evenodd" d="${d}"/>`;
const line = (color, weight, d) => `<path stroke="${color}" stroke-width="${weight}" d="${d}"/>`;
const dot = (color, x, y, r) => `<circle fill="${color}" cx="${x}" cy="${y}" r="${r}"/>`;
const ring = (color, x, y, r, weight) =>
  `<circle stroke="${color}" stroke-width="${weight}" cx="${x}" cy="${y}" r="${r}"/>`;
const group = (transform, art) => `<g transform="${transform}">${art}</g>`;
const mirror = art => art + group('translate(100 0) scale(-1 1)', art);
const radial = (count, x, y, art) => Array.from({length:count}, (_, i) =>
  group(`rotate(${i * 360 / count} ${x} ${y})`, art)).join('');
const star = (color, x, y, r) => group(`translate(${x} ${y}) scale(${r / 10})`,
  shape(color, 'M0-10 2.6-3.35 9.9-2.9 4.2 1.6 6.2 8.8 0 4.8-6.2 8.8-4.2 1.6-9.9-2.9-2.6-3.35Z'));
const glint = (color, x, y, r) => group(`translate(${x} ${y}) scale(${r / 10})`,
  shape(color, 'M0-10Q1-1 9 0 1 1 0 10-1 1-9 0-1-1 0-10Z'));

const emblems = {
  'new-year':
    line(alt, 5, 'M8 84Q50 67 92 84M31 91Q50 86 69 91') +
    radial(8, 50, 39, line(main, 5.5, 'M50 9V18')) +
    radial(8, 50, 39, dot(white, 41, 17, 2.2)) +
    glint(white, 50, 39, 19) +
    glint(alt, 13, 19, 10) + glint(alt, 87, 57, 10),

  mlk:
    shape(main, 'M50 42Q47 24 58 6Q61 23 71 30L61 38Z') +
    shape(white, 'M7 13Q39 15 55 43L64 36Q74 29 81 41L91 45L80 48Q72 72 43 71L17 87L20 72L7 69L33 57Q21 54 17 44L29 45Q15 41 11 30L24 33Q12 27 7 13ZM73 39a2.4 2.4 0 1 0 0 4.8a2.4 2.4 0 1 0 0-4.8') +
    line(alt, 3.5, 'M85 46Q87 73 63 84') +
    shape(alt, 'M84 65Q84 53 96 50Q96 62 84 65ZM77 76Q86 66 95 72Q90 81 77 76ZM70 81Q59 76 62 67Q71 70 70 81Z'),

  valentine:
    shape(main, 'M50 89C42 83 6 59 6 34C6 10 34 3 50 24C58 14 69 11 78 15C103 26 100 55 50 89Z') +
    line(white, 5, 'M17 37Q17 24 29 23M48 74Q57 68 62 62') +
    glint(alt, 77, 42, 19) + glint(white, 87, 27, 7),

  presidents:
    line(white, 4, 'M50 7V22') +
    shape(alt, 'M52 6H69L64 11L69 16H52Z') +
    shape(main, 'M23 49A27 26 0 0 1 77 49H65Q64 34 55 29Q59 40 59 49H41Q41 40 45 29Q36 34 35 49Z') +
    line(white, 5, 'M18 55H82M14 83H86') +
    line(main, 7, 'M24 64V75M37 64V75M50 64V75M63 64V75M76 64V75') +
    line(alt, 5, 'M8 91H92'),

  earth:
    ring(main, 50, 61, 31.5, 5) +
    shape(main, 'M21 48L35 36L46 39L45 46L39 46L35 52L31 52L34 58L41 58L48 63L46 71L41 73L37 84L34 80L34 69L29 65V59L24 56Z M66 35L57 39L57 44L52 49L58 51L62 48L67 51L56 54L53 61L56 66L61 66L63 77L68 76L72 66L77 62L72 56L80 59L77 46Z') +
    line(white, 4, 'M50 30V20') +
    shape(alt, 'M46 23Q21 25 18 7Q42 5 46 23ZM52 22Q55 3 82 6Q76 26 52 22Z'),

  cinco:
    group('rotate(40 50 50)',
      shape(alt, 'M45 18H55V49H45ZM41 2H59L57 16H43Z') +
      line(white, 4, 'M39 5H43M57 5H61M40 13H43M57 13H60') +
      shape(main, 'M50 34C66 34 67 44 65 52S76 63 76 77C76 103 24 103 24 77C24 63 37 60 35 52S34 34 50 34ZM50 48a10 10 0 1 0 0 20a10 10 0 1 0 0-20') +
      ring(white, 50, 58, 10, 3.5) + line(alt, 5, 'M42 79H58')) +
    line(alt, 4.5, 'M15 20L24 29M9 35L18 39M31 14L34 23M70 74L80 84M79 64L90 68M63 84L66 92') +
    glint(white, 83, 44, 10),

  mother:
    line(alt, 5, 'M50 60V92') +
    shape(alt, 'M46 89Q22 89 15 68Q37 67 46 89ZM55 87Q61 67 85 64Q80 84 55 87Z') +
    radial(7, 50, 35, shape(main, 'M50 22C35 16 40 5 50 5S65 16 50 22Z')) +
    dot(white, 50, 35, 10),

  'armed-forces':
    mirror(shape(alt, 'M4 26H24L27 37H13ZM12 43H28L30 52H20ZM21 58H31L34 66H29Z')) +
    line(main, 5, 'M50 12Q62 21 76 20L70 58Q67 74 50 87Q33 74 30 58L24 20Q38 21 50 12Z') +
    star(white, 50, 45, 18) +
    line(alt, 4, 'M42 65L50 72L58 65'),

  memorial:
    line(alt, 5, 'M46 60Q57 72 51 92') +
    shape(alt, 'M56 84Q59 65 82 64Q76 83 56 84ZM49 89Q33 91 25 73Q42 74 49 89Z') +
    shape(main, 'M46 22C47 6 26 1 19 17C4 22 9 42 25 41L35 39Q32 26 46 22ZM52 22C52 6 71 4 79 16C96 23 89 40 77 40L63 39Q65 26 52 22ZM35 44L26 46C17 47 17 62 30 64Q44 70 47 52Q40 51 35 44ZM62 44L75 46C89 47 79 67 67 65Q53 64 52 52Q59 51 62 44Z') +
    dot(white, 49, 37, 8),

  flag:
    line(white, 5, 'M13 15V90') + dot(alt, 13, 11, 6) +
    Array.from({length:7}, (_, i) => group(`translate(0 ${i * 9})`,
      shape(main, i < 4 ? 'M51 15C67 19 78 23 93 15V20C78 28 67 24 51 20Z'
        : 'M21 16C48 3 67 29 93 15V20C67 34 48 8 21 21Z'))).join('') +
    shape(alt, 'M21 16Q31 10 47 14V46Q31 42 21 48Z') +
    star(white, 28, 23, 5) + star(white, 40, 22, 5) + star(white, 34, 36, 5),

  juneteenth:
    shape(main, 'M50 5L56 17L68 10L67 24L81 23L73 35L87 41L73 47L81 59L67 58L68 72L56 65L50 77L44 65L32 72L33 58L19 59L27 47L13 41L27 35L19 23L33 24L32 10L44 17ZM50 21a20 20 0 1 0 0 40a20 20 0 1 0 0-40') +
    star(white, 50, 41, 16) +
    line(alt, 6, 'M6 90Q50 75 94 90'),

  father:
    group('rotate(-42 50 50)',
      shape(alt, 'M46 4H54L56 15L53 19V40H47V19L44 15ZM47 63H53V68H47Z') +
      shape(main, 'M42 68H58V91Q50 100 42 91Z')) +
    group('rotate(42 50 50)',
      shape(white, 'M25 12H56V32H25V26H21V35H9V9H21V17H25ZM60 13Q76 15 84 36L68 29H60Z') +
      shape(main, 'M42 36H56V91Q49 98 42 91Z') +
      line(white, 4, 'M49 71V84')),

  fourth:
    shape(main, 'M49 5C55 25 33 25 36 42Q24 34 31 20C9 56 39 58 44 55C37 48 51 34 54 30C56 40 69 44 57 55C79 54 78 32 66 20Q65 26 60 27Q59 11 49 5Z') +
    line(white, 6, 'M28 62H72') +
    shape(alt, 'M34 69H66L59 77H41ZM42 82H58L55 94H45Z') +
    star(white, 16, 17, 8) + star(white, 84, 17, 8) +
    line(alt, 4, 'M10 50L16 47M9 33L15 35M84 47L90 50M85 35L91 33'),

  labor:
    radial(8, 50, 50, shape(main, 'M41 20L44 6H56L59 20Z')) +
    ring(main, 50, 50, 30, 9) +
    shape(white, 'M49 44Q48 31 62 32L56 39L57 43L62 44L68 37Q71 52 56 51L40 67Q31 69 33 60Z') +
    dot(alt, 39, 61, 3),

  patriot:
    shape(main, 'M34 6H45L47 66H31ZM55 6H66L69 66H53Z') +
    shape(white, 'M6 81V65H13V54H22V73H28V62H39V71H45V54H55V70H61V62H72V74H78V55H87V65H94V81Z') +
    line(alt, 5, 'M15 89H85') +
    star(alt, 15, 32, 7) + star(alt, 85, 32, 7),

  indigenous:
    shape(alt, 'M25 45A25 25 0 0 1 75 45L66 39L50 51L34 39Z') +
    line(white, 4.5, 'M50 6V12M30 11L33 16M15 25L20 28M70 11L67 16M85 25L80 28') +
    shape(main, 'M4 67L34 45L48 56L41 62L33 56L24 64L33 61L43 69H4ZM40 68L66 45L96 68H78L66 56L54 68Z') +
    shape(white, 'M43 72H61C99 83 30 79 68 94H38C7 78 90 84 43 72Z'),

  halloween:
    shape(alt, 'M43 25Q51 8 65 6L68 15Q55 15 55 26Z') +
    shape(main, 'M10 42Q15 27 32 30Q45 23 62 29Q89 23 94 55Q97 90 67 88Q50 98 33 88Q1 93 6 55ZM18 39L39 54L20 56ZM82 39L61 54L80 56ZM50 50L43 61H57ZM17 61Q24 75 38 79L39 73H46V81H56V74L63 72V79Q78 74 83 61L67 67V62H59V69H36V63H29V67Z') +
    shape(white, 'M8 14Q17 11 23 18L26 14L29 18Q35 12 41 14Q31 19 26 26Q20 19 8 14Z'),

  veterans:
    shape(main, 'M14 7H38L55 37L37 42Z') +
    shape(alt, 'M62 7H86L62 42L52 24Z') +
    ring(white, 50, 67, 25, 5) + star(alt, 50, 67, 18),

  thanksgiving:
    shape(alt, 'M45 33Q37 12 55 7L61 14Q45 17 54 31ZM59 31Q61 12 89 10Q84 31 59 31Z') +
    mirror(shape(main, 'M24 41C-5 41 2 85 27 85Q9 64 24 41ZM39 35C14 34 16 87 41 89Q27 61 39 35Z')) +
    shape(main, 'M50 34C37 34 36 91 50 91S63 34 50 34Z') +
    glint(white, 21, 20, 13),

  winter:
    radial(6, 50, 50,
      line(main, 5.5, 'M50 7V33M38 15L50 25L62 15') +
      line(white, 4.5, 'M50 33L65 41.5') +
      dot(alt, 66, 22, 3.4)) +
    glint(alt, 50, 50, 10),

  christmas:
    shape('#ffce74', 'M43 78H57V95H43Z') +
    shape('#087956','M50 13L23 48H34L13 68H26L6 86H94L74 68H87L66 48H77Z') +
    shape(alt,'M50 14L26 45Q43 47 62 31ZM36 47L16 66Q36 70 70 51L64 45Q46 51 36 47ZM28 68L10 84Q46 83 74 66L66 60Q46 70 28 68Z') +
    line(white,3.7,'M25 46Q42 43 50 34Q59 44 75 46M15 67Q30 67 38 60M63 60Q72 67 85 67M8 85H92') +
    star('#ffda63',50,13,12) +
    dot('#ff354c',44,43,4.5) + dot('#ffdc78',60,53,4.2) +
    dot('#f43249',33,57,4.7) + dot('#ffdc78',27,76,4.5) +
    dot('#f43249',53,70,5.5) + dot('#fff',71,77,3.8) +
    glint(white,16,32,8) + glint(white,85,21,8),

  nye:
    radial(8, 33, 31, line(main, 5, 'M33 8V19')) +
    glint(white, 33, 31, 9) +
    radial(7, 77, 44, line(alt, 4, 'M77 26V35')) +
    dot(white, 77, 44, 4) +
    glint(alt, 65, 14, 9) + glint(main, 13, 56, 6) +
    shape(white, 'M6 89V75H16V65H28V80H34V71H42V61H48V51H52V61H58V75H66V68H80V76H85V65H94V89ZM20 71V76H24V71ZM48 68V74H52V68ZM48 79V84H52V79ZM71 74V80H75V74Z'),
};

export function holidayArt(id) {
  if (!Object.prototype.hasOwnProperty.call(emblems, id)) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="holiday-art" aria-hidden="true" width="100%" height="100%" viewBox="0 0 100 100" fill="none" stroke-linejoin="round" stroke-linecap="round">${emblems[id]}</svg>`;
}
